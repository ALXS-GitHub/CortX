//! Utilities › PDF compression, natively: nothing for the user to install.
//!
//! Two passes, in this order:
//!
//! 1. **Images** (presets `balanced` and `strong` only). Each image a page
//!    draws is measured where it is placed, so its effective resolution is
//!    known; one above the target DPI is decoded, downscaled and re-encoded
//!    as JPEG. An image is only replaced when the result is smaller, and any
//!    image this code cannot decode *exactly* (CMYK, indexed colours, masks,
//!    JBIG2, JPEG 2000, CCITT, 16 bits, a `/Decode` array…) is left as it is.
//! 2. **Structure** (always). Flate streams are inflated and deflated again at
//!    the best level, uncompressed streams get compressed, identical streams
//!    are merged, unreachable objects dropped, and the file is written with
//!    object streams and a cross-reference stream. Lossless: fonts, forms,
//!    annotations and tagging are rewritten byte for byte as they decode.
//!
//! The result is read back before it is written: if it does not load, has a
//! different page count, or is not smaller, the original bytes are written
//! instead, so the worst outcome is an unchanged copy.

use std::collections::{HashMap, HashSet};
use std::io::{Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

use flate2::read::ZlibDecoder;
use flate2::write::ZlibEncoder;
use flate2::Compression;
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, ExtendedColorType, GrayImage, ImageFormat, RgbImage};
use lopdf::content::Content;
use lopdf::{Dictionary, Document, Object, ObjectId, SaveOptions, Stream};
use serde::Serialize;

/// Above this, a stream is not inflated: a compressed "bomb" must not take
/// the app's memory with it.
const MAX_INFLATED: usize = 512 * 1024 * 1024;
/// Images above this many pixels are left alone (a 20 000 × 20 000 scan).
const MAX_PIXELS: u64 = 400_000_000;
/// Tiny images (icons, bullets) are not worth a lossy pass.
const MIN_IMAGE_BYTES: usize = 4 * 1024;
/// Nested form XObjects followed when measuring placements.
const MAX_FORM_DEPTH: usize = 12;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Preset {
    Lossless,
    Balanced,
    Strong,
}

impl Preset {
    fn parse(value: &str) -> Result<Self, String> {
        match value {
            "lossless" => Ok(Self::Lossless),
            "balanced" => Ok(Self::Balanced),
            "strong" => Ok(Self::Strong),
            other => Err(format!("unknown preset: {other}")),
        }
    }

    /// Default target resolution and JPEG quality of the lossy presets.
    fn defaults(self) -> Option<(u32, u8)> {
        match self {
            Self::Lossless => None,
            Self::Balanced => Some((150, 75)),
            Self::Strong => Some((100, 60)),
        }
    }
}

#[derive(Debug, Clone)]
struct Options {
    preset: Preset,
    max_dpi: u32,
    jpeg_quality: u8,
    grayscale: bool,
    strip_metadata: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PdfCompressResult {
    pub size_before: u64,
    pub size_after: u64,
    pub images_recompressed: u32,
    pub pages_count: u32,
    /// The rewrite was not smaller (or did not read back), so the original
    /// bytes were written unchanged.
    pub kept_original: bool,
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn pdf_compress(
    input: String,
    output: String,
    preset: String,
    max_dpi: Option<u32>,
    jpeg_quality: Option<u8>,
    grayscale: bool,
    strip_metadata: bool,
) -> Result<PdfCompressResult, String> {
    let preset = Preset::parse(&preset)?;
    let (default_dpi, default_quality) = preset.defaults().unwrap_or((150, 75));
    let options = Options {
        preset,
        max_dpi: max_dpi.unwrap_or(default_dpi).clamp(36, 1200),
        jpeg_quality: jpeg_quality.unwrap_or(default_quality).clamp(10, 100),
        grayscale,
        strip_metadata,
    };

    tauri::async_runtime::spawn_blocking(move || {
        compress_file(Path::new(&input), Path::new(&output), &options)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn compress_file(
    input: &Path,
    output: &Path,
    options: &Options,
) -> Result<PdfCompressResult, String> {
    let original =
        std::fs::read(input).map_err(|e| format!("cannot read {}: {e}", input.display()))?;
    let (bytes, result) = compress_bytes(&original, options)?;

    // Through a temporary file next to the target, so a failed write never
    // leaves half a PDF — and so the input itself can be the output.
    let tmp = output.with_extension("pdf.cortx-tmp");
    std::fs::write(&tmp, &bytes).map_err(|e| format!("cannot write {}: {e}", tmp.display()))?;
    if let Err(e) = std::fs::rename(&tmp, output) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("cannot write {}: {e}", output.display()));
    }
    Ok(result)
}

/// The whole pipeline on bytes: what to write, and what happened.
fn compress_bytes(
    original: &[u8],
    options: &Options,
) -> Result<(Vec<u8>, PdfCompressResult), String> {
    let mut doc = match Document::load_mem(original) {
        Ok(doc) => doc,
        Err(e) if looks_encrypted(original) => return Err(format!("encrypted: {e}")),
        Err(e) => return Err(format!("not a readable PDF: {e}")),
    };
    if doc.trailer.has(b"Encrypt") || doc.was_encrypted() {
        return Err("encrypted: password-protected PDFs cannot be compressed".into());
    }

    let pages_count = doc.get_pages().len() as u32;
    let size_before = original.len() as u64;

    let images_recompressed = if options.preset == Preset::Lossless {
        0
    } else {
        recompress_images(&mut doc, options)
    };

    if options.strip_metadata {
        strip_metadata(&mut doc);
    }
    recompress_streams(&mut doc);
    dedupe_streams(&mut doc);
    doc.prune_objects();

    let mut rewritten = Vec::with_capacity(original.len());
    let save_options = SaveOptions::builder()
        .use_object_streams(true)
        .use_xref_streams(true)
        .compression_level(9)
        .build();
    let saved = doc.save_with_options(&mut rewritten, save_options).is_ok();

    // Read back what was produced: anything that does not load with the same
    // page count is discarded in favour of the original.
    let sound = saved
        && Document::load_mem(&rewritten)
            .map(|check| check.get_pages().len() as u32 == pages_count)
            .unwrap_or(false);

    let (bytes, kept_original) = if sound && rewritten.len() < original.len() {
        (rewritten, false)
    } else {
        (original.to_vec(), true)
    };

    let result = PdfCompressResult {
        size_before,
        size_after: bytes.len() as u64,
        images_recompressed: if kept_original {
            0
        } else {
            images_recompressed
        },
        pages_count,
        kept_original,
    };
    Ok((bytes, result))
}

/// A PDF lopdf could not open, with an `/Encrypt` entry somewhere in its
/// trailer: say "encrypted", not "damaged".
fn looks_encrypted(bytes: &[u8]) -> bool {
    let tail = &bytes[bytes.len().saturating_sub(64 * 1024)..];
    tail.windows(8).any(|w| w == b"/Encrypt")
}

// ---------------------------------------------------------------------------
// Structure pass
// ---------------------------------------------------------------------------

/// Inflates a zlib stream, failing on any error: lopdf's own decoder keeps
/// partial output on a corrupt stream, and re-deflating that would truncate it.
fn inflate_strict(data: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::with_capacity(data.len().saturating_mul(4).min(64 * 1024 * 1024));
    let mut decoder = ZlibDecoder::new(data).take(MAX_INFLATED as u64 + 1);
    decoder.read_to_end(&mut out).ok()?;
    (out.len() <= MAX_INFLATED).then_some(out)
}

fn deflate_best(data: &[u8]) -> Option<Vec<u8>> {
    let mut encoder = ZlibEncoder::new(Vec::with_capacity(data.len() / 2), Compression::best());
    encoder.write_all(data).ok()?;
    encoder.finish().ok()
}

/// A stream's filters and their parameters, one entry per filter.
struct Filters {
    names: Vec<Vec<u8>>,
    parms: Vec<Option<Object>>,
}

impl Filters {
    /// `None` for anything malformed, or a single `/DecodeParms` dictionary
    /// shared by several filters (ambiguous: leave such a stream alone).
    fn of(stream: &Stream) -> Option<Filters> {
        let names: Vec<Vec<u8>> = match stream.dict.get(b"Filter") {
            Err(_) => Vec::new(),
            Ok(Object::Name(name)) => vec![name.clone()],
            Ok(Object::Array(items)) => items
                .iter()
                .map(|f| f.as_name().map(<[u8]>::to_vec))
                .collect::<Result<_, _>>()
                .ok()?,
            Ok(_) => return None,
        };
        let parms: Vec<Option<Object>> = match stream.dict.get(b"DecodeParms") {
            Err(_) | Ok(Object::Null) => vec![None; names.len()],
            Ok(Object::Dictionary(dict)) if names.len() == 1 => {
                vec![Some(Object::Dictionary(dict.clone()))]
            }
            Ok(Object::Array(items)) if items.len() == names.len() => items
                .iter()
                .map(|p| if p.is_null() { None } else { Some(p.clone()) })
                .collect(),
            _ => return None,
        };
        Some(Filters { names, parms })
    }

    /// How many leading filters are ASCII armour (`/ASCII85Decode`,
    /// `/ASCIIHexDecode`): pure overhead in a binary file.
    fn ascii_prefix(&self) -> usize {
        self.names
            .iter()
            .take_while(|n| {
                matches!(
                    n.as_slice(),
                    b"ASCII85Decode" | b"A85" | b"ASCIIHexDecode" | b"AHx"
                )
            })
            .count()
    }

    /// Writes `names`/`parms` from `from` on into a stream dictionary.
    fn apply(&self, from: usize, dict: &mut Dictionary) {
        let names = &self.names[from..];
        let parms = &self.parms[from..];
        dict.remove(b"Filter");
        dict.remove(b"DecodeParms");
        match names.len() {
            0 => {}
            1 => {
                dict.set("Filter", Object::Name(names[0].clone()));
                if let Some(p) = &parms[0] {
                    dict.set("DecodeParms", p.clone());
                }
            }
            _ => {
                dict.set(
                    "Filter",
                    Object::Array(names.iter().cloned().map(Object::Name).collect()),
                );
                if parms.iter().any(Option::is_some) {
                    dict.set(
                        "DecodeParms",
                        Object::Array(
                            parms
                                .iter()
                                .map(|p| p.clone().unwrap_or(Object::Null))
                                .collect(),
                        ),
                    );
                }
            }
        }
    }
}

/// Removes the first `count` (ASCII) filters by decoding them.
fn strip_ascii(stream: &Stream, count: usize) -> Option<Vec<u8>> {
    if count == 0 {
        return Some(stream.content.clone());
    }
    let filters = Filters::of(stream)?;
    let mut armour = Stream::new(Dictionary::new(), stream.content.clone());
    Filters {
        names: filters.names[..count].to_vec(),
        parms: vec![None; count],
    }
    .apply(0, &mut armour.dict);
    armour.get_plain_content_with_limit(MAX_INFLATED).ok()
}

/// What the structure pass would make of one stream: its new bytes and
/// filters, when smaller.
fn repack(stream: &Stream) -> Option<(Vec<u8>, Filters)> {
    let filters = Filters::of(stream)?;
    let ascii = filters.ascii_prefix();
    let rest = &filters.names[ascii..];
    let rest_parms = &filters.parms[ascii..];

    let (content, names, parms) = match rest {
        // Stored raw: deflate it.
        [] if rest_parms.is_empty() => {
            let plain = strip_ascii(stream, ascii)?;
            (
                deflate_best(&plain)?,
                vec![b"FlateDecode".to_vec()],
                vec![None],
            )
        }
        // Flate: inflate strictly and deflate at the best level. A predictor
        // (`/DecodeParms`) applies to the inflated bytes, so it stays valid.
        [flate] if flate == b"FlateDecode" || flate == b"Fl" => {
            let plain = inflate_strict(&strip_ascii(stream, ascii)?)?;
            (
                deflate_best(&plain)?,
                vec![b"FlateDecode".to_vec()],
                rest_parms.to_vec(),
            )
        }
        // Anything else (DCT, JBIG2, CCITT…) only loses its ASCII armour.
        _ if ascii > 0 => (
            strip_ascii(stream, ascii)?,
            rest.to_vec(),
            rest_parms.to_vec(),
        ),
        _ => return None,
    };
    (content.len() < stream.content.len()).then_some((content, Filters { names, parms }))
}

/// Re-deflates every Flate stream at the best level, compresses streams
/// stored raw and drops ASCII armour. A stream is only touched when that
/// makes it smaller; other filters (DCT, JBIG2, JPX, CCITT, LZW…) are kept
/// as they are.
fn recompress_streams(doc: &mut Document) {
    // Independent per stream, and deflate at level 9 is the slow part.
    let objects = &doc.objects;
    let jobs: Vec<ObjectId> = objects
        .iter()
        .filter_map(|(id, object)| {
            let stream = object.as_stream().ok()?;
            let ty = stream
                .dict
                .get(b"Type")
                .and_then(Object::as_name)
                .unwrap_or(b"");
            // Regenerated on save, or (XMP) expected uncompressed by PDF/A readers.
            if matches!(ty, b"XRef" | b"ObjStm" | b"Metadata") {
                return None;
            }
            Some(*id)
        })
        .collect();

    let results = parallel_map(&jobs, |id| repack(objects.get(id)?.as_stream().ok()?));

    for (id, packed) in jobs.into_iter().zip(results) {
        let Some((content, filters)) = packed else {
            continue;
        };
        if let Some(Object::Stream(stream)) = doc.objects.get_mut(&id) {
            filters.apply(0, &mut stream.dict);
            stream.set_content(content);
        }
    }
}

/// Merges streams with the same dictionary and the same bytes (the same logo
/// embedded on every page by a careless generator), then points every
/// reference at the one kept.
fn dedupe_streams(doc: &mut Document) {
    use std::hash::{Hash, Hasher};

    let mut buckets: HashMap<u64, Vec<ObjectId>> = HashMap::new();
    for (id, object) in &doc.objects {
        let Ok(stream) = object.as_stream() else {
            continue;
        };
        if stream.content.len() < 64 {
            continue;
        }
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        stream.content.hash(&mut hasher);
        stream.dict.len().hash(&mut hasher);
        buckets.entry(hasher.finish()).or_default().push(*id);
    }

    let mut replace: HashMap<ObjectId, ObjectId> = HashMap::new();
    for ids in buckets.values().filter(|ids| ids.len() > 1) {
        let mut kept: Vec<ObjectId> = Vec::new();
        for id in ids {
            let Ok(stream) = doc.objects[id].as_stream() else {
                continue;
            };
            let same = kept.iter().find(|k| {
                doc.objects[*k]
                    .as_stream()
                    .map(|other| {
                        other.content == stream.content && same_dict(&other.dict, &stream.dict)
                    })
                    .unwrap_or(false)
            });
            match same {
                Some(k) => {
                    replace.insert(*id, *k);
                }
                None => kept.push(*id),
            }
        }
    }
    if replace.is_empty() {
        return;
    }

    let action = |object: &mut Object| {
        if let Object::Reference(id) = object {
            if let Some(target) = replace.get(id) {
                *id = *target;
            }
        }
    };
    doc.traverse_objects(action);
}

/// Dictionaries equal regardless of key order (`/Length` included: same
/// bytes, same length).
fn same_dict(a: &Dictionary, b: &Dictionary) -> bool {
    a.len() == b.len()
        && a.iter()
            .all(|(k, v)| b.get(k).map(|w| w == v).unwrap_or(false))
}

/// Document information, XMP packets, private application data and page
/// thumbnails: everything a reader does not need to show the document.
fn strip_metadata(doc: &mut Document) {
    doc.trailer.remove(b"Info");
    for object in doc.objects.values_mut() {
        let dict = match object {
            Object::Dictionary(dict) => dict,
            Object::Stream(stream) => &mut stream.dict,
            _ => continue,
        };
        // `/Metadata` is always an XMP stream (PDF 32000 14.3.2).
        if matches!(
            dict.get(b"Metadata"),
            Ok(Object::Reference(_)) | Ok(Object::Stream(_))
        ) {
            dict.remove(b"Metadata");
        }
        dict.remove(b"PieceInfo");
        if dict.has_type(b"Page") {
            dict.remove(b"Thumb");
        }
    }
}

// ---------------------------------------------------------------------------
// Image pass
// ---------------------------------------------------------------------------

/// `[a b c d e f]`, as in the PDF `cm` operator.
#[derive(Debug, Clone, Copy)]
struct Matrix([f64; 6]);

impl Matrix {
    const IDENTITY: Matrix = Matrix([1.0, 0.0, 0.0, 1.0, 0.0, 0.0]);

    /// `self × other`: `self` applied first, as `cm` concatenates onto the CTM.
    fn then(self, other: Matrix) -> Matrix {
        let [a, b, c, d, e, f] = self.0;
        let [a2, b2, c2, d2, e2, f2] = other.0;
        Matrix([
            a * a2 + b * c2,
            a * b2 + b * d2,
            c * a2 + d * c2,
            c * b2 + d * d2,
            e * a2 + f * c2 + e2,
            e * b2 + f * d2 + f2,
        ])
    }

    fn from_operands(operands: &[Object]) -> Option<Matrix> {
        if operands.len() != 6 {
            return None;
        }
        let mut m = [0.0; 6];
        for (slot, value) in m.iter_mut().zip(operands) {
            *slot = value.as_float_f64().ok()?;
        }
        Some(Matrix(m))
    }

    /// Size in points of the unit square (an image) drawn under this matrix.
    fn extents(self) -> (f64, f64) {
        let [a, b, c, d, ..] = self.0;
        (a.hypot(b), c.hypot(d))
    }
}

/// The largest size, in points, at which each image is drawn.
#[derive(Debug, Default, Clone, Copy)]
struct Placement {
    width_pt: f64,
    height_pt: f64,
}

impl Placement {
    fn grow(&mut self, width_pt: f64, height_pt: f64) {
        if width_pt.is_finite() && height_pt.is_finite() {
            self.width_pt = self.width_pt.max(width_pt);
            self.height_pt = self.height_pt.max(height_pt);
        }
    }
}

fn deref<'a>(doc: &'a Document, object: &'a Object) -> &'a Object {
    doc.dereference(object).map(|(_, o)| o).unwrap_or(object)
}

fn dict_of<'a>(doc: &'a Document, object: &'a Object) -> Option<&'a Dictionary> {
    match deref(doc, object) {
        Object::Dictionary(dict) => Some(dict),
        Object::Stream(stream) => Some(&stream.dict),
        _ => None,
    }
}

/// A page attribute, following `/Parent` for the inheritable ones.
fn inherited<'a>(doc: &'a Document, page_id: ObjectId, key: &[u8]) -> Option<&'a Object> {
    let mut current = doc.get_dictionary(page_id).ok()?;
    for _ in 0..64 {
        if let Ok(value) = current.get(key) {
            return Some(value);
        }
        current = doc
            .get_dictionary(current.get(b"Parent").ok()?.as_reference().ok()?)
            .ok()?;
    }
    None
}

fn page_size(doc: &Document, page_id: ObjectId) -> (f64, f64) {
    let rect = inherited(doc, page_id, b"MediaBox")
        .map(|o| deref(doc, o))
        .and_then(|o| o.as_array().ok());
    let numbers: Vec<f64> = rect
        .map(|r| {
            r.iter()
                .filter_map(|n| deref(doc, n).as_float_f64().ok())
                .collect()
        })
        .unwrap_or_default();
    if numbers.len() == 4 {
        (
            (numbers[2] - numbers[0]).abs(),
            (numbers[3] - numbers[1]).abs(),
        )
    } else {
        (612.0, 792.0)
    }
}

/// `/XObject` entries of a resource dictionary that are indirect objects.
fn xobjects(doc: &Document, resources: Option<&Dictionary>) -> Vec<(Vec<u8>, ObjectId)> {
    let Some(entries) = resources
        .and_then(|r| r.get(b"XObject").ok())
        .and_then(|x| dict_of(doc, x))
    else {
        return Vec::new();
    };
    entries
        .iter()
        .filter_map(|(name, value)| Some((name.clone(), value.as_reference().ok()?)))
        .collect()
}

fn subtype(doc: &Document, id: ObjectId) -> &[u8] {
    doc.get_object(id)
        .ok()
        .and_then(|o| o.as_stream().ok())
        .and_then(|s| s.dict.get(b"Subtype").ok())
        .and_then(|s| s.as_name().ok())
        .unwrap_or(b"")
}

struct Walker<'a> {
    doc: &'a Document,
    placements: HashMap<ObjectId, Placement>,
    /// Every image found in a resource dictionary that was walked.
    candidates: HashSet<ObjectId>,
    forms: HashMap<ObjectId, Option<Vec<lopdf::content::Operation>>>,
    budget: usize,
}

impl<'a> Walker<'a> {
    fn walk(
        &mut self,
        operations: &[lopdf::content::Operation],
        resources: Option<&'a Dictionary>,
        ctm: Matrix,
        depth: usize,
        chain: &mut Vec<ObjectId>,
    ) {
        let names: HashMap<Vec<u8>, ObjectId> = xobjects(self.doc, resources).into_iter().collect();
        for id in names.values() {
            if subtype(self.doc, *id) == b"Image" {
                self.candidates.insert(*id);
            }
        }

        let mut stack: Vec<Matrix> = Vec::new();
        let mut ctm = ctm;
        for op in operations {
            if self.budget == 0 {
                return;
            }
            self.budget -= 1;
            match op.operator.as_str() {
                "q" => stack.push(ctm),
                "Q" => ctm = stack.pop().unwrap_or(ctm),
                "cm" => {
                    if let Some(m) = Matrix::from_operands(&op.operands) {
                        ctm = m.then(ctm);
                    }
                }
                "Do" => {
                    let Some(id) = op
                        .operands
                        .first()
                        .and_then(|o| o.as_name().ok())
                        .and_then(|n| names.get(n))
                    else {
                        continue;
                    };
                    match subtype(self.doc, *id) {
                        b"Image" => {
                            let (w, h) = ctm.extents();
                            self.placements.entry(*id).or_default().grow(w, h);
                        }
                        b"Form" if depth < MAX_FORM_DEPTH && !chain.contains(id) => {
                            self.walk_form(*id, resources, ctm, depth, chain)
                        }
                        _ => {}
                    }
                }
                _ => {}
            }
        }
    }

    fn walk_form(
        &mut self,
        id: ObjectId,
        parent_resources: Option<&'a Dictionary>,
        ctm: Matrix,
        depth: usize,
        chain: &mut Vec<ObjectId>,
    ) {
        let doc = self.doc;
        let Ok(stream) = doc.get_object(id).and_then(Object::as_stream) else {
            return;
        };
        let matrix = stream
            .dict
            .get(b"Matrix")
            .ok()
            .and_then(|m| deref(doc, m).as_array().ok())
            .and_then(|m| Matrix::from_operands(m))
            .unwrap_or(Matrix::IDENTITY);
        // A form without its own resources uses its parent's (PDF 1.1 files).
        let resources = stream
            .dict
            .get(b"Resources")
            .ok()
            .and_then(|r| dict_of(doc, r))
            .or(parent_resources);

        let parsed = self.forms.entry(id).or_insert_with(|| {
            stream
                .get_plain_content_with_limit(64 * 1024 * 1024)
                .ok()
                .and_then(|bytes| Content::decode(&bytes).ok())
                .map(|c| c.operations)
        });
        let Some(operations) = parsed.clone() else {
            return;
        };
        chain.push(id);
        self.walk(&operations, resources, matrix.then(ctm), depth + 1, chain);
        chain.pop();
    }
}

/// Where each image is drawn, from every page's content.
fn measure_placements(doc: &Document) -> HashMap<ObjectId, Placement> {
    let mut walker = Walker {
        doc,
        placements: HashMap::new(),
        candidates: HashSet::new(),
        forms: HashMap::new(),
        budget: 20_000_000,
    };
    // Images in a page's resources, at the page's size: the most they can
    // cover. Used for those drawn some other way (a pattern…).
    let mut assumed: HashMap<ObjectId, Placement> = HashMap::new();
    // Pages whose content could not be read (or measured in full): their
    // images count as filling the page, whatever was measured elsewhere.
    let mut unmeasured: HashMap<ObjectId, Placement> = HashMap::new();

    for page_id in doc.page_iter() {
        let resources = inherited(doc, page_id, b"Resources").and_then(|r| dict_of(doc, r));
        let content = doc
            .get_page_content_with_limit(page_id, 256 * 1024 * 1024)
            .ok();
        let operations = content
            .and_then(|bytes| Content::decode(&bytes).ok())
            .map(|c| c.operations);
        let (page_w, page_h) = page_size(doc, page_id);

        let measured = match operations {
            Some(operations) => {
                walker.walk(&operations, resources, Matrix::IDENTITY, 0, &mut Vec::new());
                walker.budget > 0
            }
            None => false,
        };
        for (_, id) in xobjects(doc, resources) {
            if subtype(doc, id) == b"Image" {
                walker.candidates.insert(id);
                assumed.entry(id).or_default().grow(page_w, page_h);
                if !measured {
                    unmeasured.entry(id).or_default().grow(page_w, page_h);
                }
            }
        }
    }

    let mut placements = walker.placements;
    for id in walker.candidates {
        if let Some(f) = assumed.get(&id) {
            placements.entry(id).or_insert(*f);
        }
    }
    for (id, f) in unmeasured {
        placements
            .entry(id)
            .or_default()
            .grow(f.width_pt, f.height_pt);
    }
    placements.retain(|_, p| p.width_pt > 0.0 && p.height_pt > 0.0);
    placements
}

/// Components of a colour space this pass can re-encode as baseline JPEG
/// without changing a pixel's meaning: gray (1) or RGB (3). Everything else
/// (CMYK, indexed, Lab, separations…) is `None` and the image is skipped.
fn color_components(doc: &Document, space: &Object) -> Option<u8> {
    match deref(doc, space) {
        Object::Name(name) => match name.as_slice() {
            b"DeviceGray" | b"G" => Some(1),
            b"DeviceRGB" | b"RGB" => Some(3),
            _ => None,
        },
        Object::Array(items) => {
            let family = items.first().and_then(|f| f.as_name().ok())?;
            match family {
                b"CalGray" => Some(1),
                b"CalRGB" => Some(3),
                b"ICCBased" => {
                    let profile = doc
                        .get_object(items.get(1)?.as_reference().ok()?)
                        .ok()?
                        .as_stream()
                        .ok()?;
                    match profile.dict.get(b"N").ok()?.as_i64().ok()? {
                        1 => Some(1),
                        3 => Some(3),
                        _ => None,
                    }
                }
                _ => None,
            }
        }
        _ => None,
    }
}

/// What the image pass knows about one image before decoding it.
struct ImageJob {
    id: ObjectId,
    width: u32,
    height: u32,
    components: u8,
    /// `Some(n)`: a JPEG, under `n` filters of ASCII armour.
    jpeg_under: Option<usize>,
    /// Where the image is drawn largest, in points.
    placement: Placement,
}

impl ImageJob {
    /// Scale (≤ 1) that leaves the image `dpi` where it is drawn largest.
    fn scale_for(&self, dpi: u32) -> f64 {
        let needed_w = self.placement.width_pt / 72.0 * f64::from(dpi);
        let needed_h = self.placement.height_pt / 72.0 * f64::from(dpi);
        (needed_w / f64::from(self.width))
            .max(needed_h / f64::from(self.height))
            .min(1.0)
    }
}

fn image_job(doc: &Document, id: ObjectId, placement: Placement) -> Option<ImageJob> {
    let stream = doc.get_object(id).ok()?.as_stream().ok()?;
    let dict = &stream.dict;
    let int = |key: &[u8]| {
        dict.get(key)
            .ok()
            .map(|v| deref(doc, v))
            .and_then(|v| v.as_i64().ok())
    };

    if stream.content.len() < MIN_IMAGE_BYTES {
        return None;
    }
    if dict
        .get(b"ImageMask")
        .and_then(Object::as_bool)
        .unwrap_or(false)
    {
        return None;
    }
    // A colour-key mask names exact sample values JPEG would not keep; a
    // `/Decode` array remaps them; `/Alternates` and `/OPI` point at the
    // same picture elsewhere.
    if matches!(
        dict.get(b"Mask").map(|m| deref(doc, m)),
        Ok(Object::Array(_))
    ) || dict.has(b"Decode")
        || dict.has(b"Alternates")
        || dict.has(b"OPI")
        || dict.has(b"SMaskInData")
    {
        return None;
    }
    // A soft mask with `/Matte` must keep the image's exact dimensions.
    if let Ok(smask) = dict.get(b"SMask") {
        if dict_of(doc, smask).map(|s| s.has(b"Matte")).unwrap_or(true) {
            return None;
        }
    }
    if int(b"BitsPerComponent") != Some(8) {
        return None;
    }
    let width = u32::try_from(int(b"Width")?).ok()?;
    let height = u32::try_from(int(b"Height")?).ok()?;
    if width < 16 || height < 16 || u64::from(width) * u64::from(height) > MAX_PIXELS {
        return None;
    }
    let components = color_components(doc, dict.get(b"ColorSpace").ok()?)?;

    let filters = Filters::of(stream)?;
    let ascii = filters.ascii_prefix();
    let jpeg_under = match &filters.names[ascii..] {
        [only] if only == b"DCTDecode" || only == b"DCT" => {
            // `/ColorTransform` overrides how the JPEG's components are read.
            if filters.parms[ascii]
                .as_ref()
                .and_then(|p| dict_of(doc, p))
                .map(|p| p.has(b"ColorTransform"))
                .unwrap_or(false)
            {
                return None;
            }
            Some(ascii)
        }
        rest if rest.iter().all(|f| {
            matches!(
                f.as_slice(),
                b"FlateDecode" | b"Fl" | b"LZWDecode" | b"LZW" | b"RunLengthDecode" | b"RL"
            )
        }) =>
        {
            None
        }
        _ => return None,
    };

    Some(ImageJob {
        id,
        width,
        height,
        components,
        jpeg_under,
        placement,
    })
}

/// A diagram, a chart, a screenshot, line art: large areas of one exact
/// colour, so most pixels equal their left neighbour (in a photo or a scan,
/// noise makes that rare). JPEG would smear its edges and small text, so it
/// stays lossless.
fn is_graphic(image: &DynamicImage) -> bool {
    let (data, channels, width, height) = match image {
        DynamicImage::ImageLuma8(img) => (
            img.as_raw().as_slice(),
            1usize,
            img.width() as usize,
            img.height() as usize,
        ),
        DynamicImage::ImageRgb8(img) => (
            img.as_raw().as_slice(),
            3usize,
            img.width() as usize,
            img.height() as usize,
        ),
        _ => return false,
    };
    if width < 2 {
        return false;
    }
    let row_len = width * channels;
    // A few million pixels are plenty to judge.
    let row_step = (width * height / 4_000_000).max(1);
    let (mut same, mut total) = (0usize, 0usize);
    for row in data.chunks_exact(row_len).step_by(row_step) {
        for (left, px) in row
            .chunks_exact(channels)
            .zip(row.chunks_exact(channels).skip(1))
        {
            same += usize::from(left == px);
            total += 1;
        }
    }
    total > 0 && same as f64 >= total as f64 * 0.75
}

/// Rows filtered with the PNG predictor that suits each best (the usual
/// minimum-sum-of-absolute-differences heuristic), for `/Predictor 15`.
fn png_predict(data: &[u8], row_len: usize, bpp: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len() + data.len() / row_len.max(1) + 1);
    let zeros = vec![0u8; row_len];
    let mut candidate = vec![0u8; row_len];
    let mut best = vec![0u8; row_len];
    for (index, row) in data.chunks_exact(row_len).enumerate() {
        let prev = if index == 0 {
            &zeros[..]
        } else {
            &data[(index - 1) * row_len..index * row_len]
        };
        let mut best_kind = 0u8;
        let mut best_cost = u64::MAX;
        for kind in 0..=4u8 {
            for i in 0..row_len {
                let a = if i >= bpp { row[i - bpp] } else { 0 };
                let b = prev[i];
                let c = if i >= bpp { prev[i - bpp] } else { 0 };
                let predicted = match kind {
                    0 => 0,
                    1 => a,
                    2 => b,
                    3 => ((u16::from(a) + u16::from(b)) / 2) as u8,
                    _ => {
                        let p = i16::from(a) + i16::from(b) - i16::from(c);
                        let (pa, pb, pc) = (
                            (p - i16::from(a)).abs(),
                            (p - i16::from(b)).abs(),
                            (p - i16::from(c)).abs(),
                        );
                        if pa <= pb && pa <= pc {
                            a
                        } else if pb <= pc {
                            b
                        } else {
                            c
                        }
                    }
                };
                candidate[i] = row[i].wrapping_sub(predicted);
            }
            let cost: u64 = candidate
                .iter()
                .map(|v| u64::from((*v as i8).unsigned_abs()))
                .sum();
            if cost < best_cost {
                best_cost = cost;
                best_kind = kind;
                best.copy_from_slice(&candidate);
            }
        }
        out.push(best_kind);
        out.extend_from_slice(&best);
    }
    out
}

/// Decodes, downscales and re-encodes one image; `None` when that would not
/// be smaller, or when anything about the image is not what it claims.
fn reencode(job: &ImageJob, stream: &Stream, options: &Options) -> Option<Stream> {
    let (w, h) = (job.width, job.height);
    let image: DynamicImage = if let Some(ascii) = job.jpeg_under {
        let jpeg = strip_ascii(stream, ascii)?;
        let decoded = image::load_from_memory_with_format(&jpeg, ImageFormat::Jpeg).ok()?;
        if decoded.width() != w || decoded.height() != h {
            return None;
        }
        match (job.components, decoded) {
            (1, img @ DynamicImage::ImageLuma8(_)) => img,
            (3, img @ DynamicImage::ImageRgb8(_)) => img,
            _ => return None,
        }
    } else {
        let expected = w as usize * h as usize * job.components as usize;
        let raw = stream
            .get_plain_content_with_limit(expected.saturating_add(1024 * 1024))
            .ok()?;
        if raw.len() < expected {
            return None;
        }
        let raw = raw[..expected].to_vec();
        match job.components {
            1 => DynamicImage::ImageLuma8(GrayImage::from_raw(w, h, raw)?),
            3 => DynamicImage::ImageRgb8(RgbImage::from_raw(w, h, raw)?),
            _ => return None,
        }
    };

    // A JPEG is a photo already; anything else is judged by its colours.
    let graphic = job.jpeg_under.is_none() && is_graphic(&image);
    let to_gray = options.grayscale && job.components == 3;
    // Graphics keep twice the resolution: small text in a diagram must
    // stay readable.
    let scale = job.scale_for(if graphic {
        options.max_dpi.saturating_mul(2)
    } else {
        options.max_dpi
    });
    let downscale = scale < 0.9;
    if graphic && !downscale && !to_gray {
        // Nothing lossy to do: the structure pass re-deflates it.
        return None;
    }

    let image = if downscale {
        let nw = ((f64::from(w) * scale).round() as u32).max(1);
        let nh = ((f64::from(h) * scale).round() as u32).max(1);
        image.resize_exact(nw, nh, FilterType::Lanczos3)
    } else {
        image
    };
    let image = if to_gray {
        DynamicImage::ImageLuma8(image.to_luma8())
    } else {
        image
    };
    let (pixels, color, channels) = match &image {
        DynamicImage::ImageLuma8(img) => (img.as_raw().as_slice(), ExtendedColorType::L8, 1usize),
        DynamicImage::ImageRgb8(img) => (img.as_raw().as_slice(), ExtendedColorType::Rgb8, 3usize),
        _ => return None,
    };
    let (nw, nh) = (image.width(), image.height());

    let mut dict = stream.dict.clone();
    dict.remove(b"DecodeParms");
    dict.set("Width", i64::from(nw));
    dict.set("Height", i64::from(nh));
    dict.set("BitsPerComponent", 8);
    if to_gray {
        dict.set("ColorSpace", Object::Name(b"DeviceGray".to_vec()));
    }

    let (encoded, min_gain) = if graphic {
        let packed = deflate_best(&png_predict(pixels, nw as usize * channels, channels))?;
        dict.set("Filter", Object::Name(b"FlateDecode".to_vec()));
        let mut parms = Dictionary::new();
        parms.set("Predictor", 15);
        parms.set("Colors", channels as i64);
        parms.set("BitsPerComponent", 8);
        parms.set("Columns", i64::from(nw));
        dict.set("DecodeParms", Object::Dictionary(parms));
        (packed, 0.95)
    } else {
        let mut jpeg = Vec::new();
        JpegEncoder::new_with_quality(&mut jpeg, options.jpeg_quality)
            .encode(pixels, nw, nh, color)
            .ok()?;
        dict.set("Filter", Object::Name(b"DCTDecode".to_vec()));
        // Same size, same colours: re-encoding a JPEG only costs quality for
        // little, and a raw photo going to JPEG must gain a lot to be worth it.
        let min_gain = match (downscale || to_gray, job.jpeg_under.is_some()) {
            (true, _) => 0.95,
            (false, true) => 0.8,
            (false, false) => 0.6,
        };
        (jpeg, min_gain)
    };

    if (encoded.len() as f64) >= stream.content.len() as f64 * min_gain {
        return None;
    }
    Some(Stream::new(dict, encoded).with_compression(false))
}

fn recompress_images(doc: &mut Document, options: &Options) -> u32 {
    let placements = measure_placements(doc);
    let jobs: Vec<ImageJob> = placements
        .iter()
        .filter_map(|(id, placement)| image_job(doc, *id, *placement))
        .collect();

    let objects = &doc.objects;
    let results = parallel_map(&jobs, |job| {
        reencode(job, objects.get(&job.id)?.as_stream().ok()?, options)
    });

    let mut count = 0;
    for (job, stream) in jobs.iter().zip(results) {
        if let Some(stream) = stream {
            doc.objects.insert(job.id, Object::Stream(stream));
            count += 1;
        }
    }
    count
}

/// `items.map(f)` on a few threads, results in order.
fn parallel_map<T: Sync, R: Send>(
    items: &[T],
    f: impl Fn(&T) -> Option<R> + Sync,
) -> Vec<Option<R>> {
    let threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1)
        .clamp(1, 4)
        .min(items.len().max(1));
    let next = AtomicUsize::new(0);
    let results: Mutex<Vec<Option<R>>> = Mutex::new((0..items.len()).map(|_| None).collect());

    std::thread::scope(|scope| {
        for _ in 0..threads {
            scope.spawn(|| loop {
                let index = next.fetch_add(1, Ordering::Relaxed);
                let Some(item) = items.get(index) else { break };
                let value = f(item);
                if let Ok(mut results) = results.lock() {
                    results[index] = value;
                }
            });
        }
    });

    results.into_inner().unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::dictionary;

    /// A one-page PDF with a big photo-like RGB image stored raw under
    /// Flate (noise and gradients: Flate does poorly, JPEG well), some text in
    /// a standard font, and an Info dictionary.
    fn sample_pdf(width: u32, height: u32) -> Vec<u8> {
        save(sample_doc(width, height))
    }

    fn save(mut doc: Document) -> Vec<u8> {
        let mut bytes = Vec::new();
        doc.save_to(&mut bytes).unwrap();
        bytes
    }

    /// Gradients plus noise: what a photo looks like to a compressor.
    fn photo(width: u32, height: u32) -> Vec<u8> {
        let mut seed: u32 = 12345;
        let mut pixels = Vec::with_capacity((width * height * 3) as usize);
        for y in 0..height {
            for x in 0..width {
                seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
                let noise = ((seed >> 16) & 0x1f) as i32 - 16;
                let r = ((x * 255 / width) as i32 + noise).clamp(0, 255) as u8;
                let g = ((y * 255 / height) as i32 + noise).clamp(0, 255) as u8;
                let b = (((x + y) * 255 / (width + height)) as i32 - noise).clamp(0, 255) as u8;
                pixels.extend_from_slice(&[r, g, b]);
            }
        }
        pixels
    }

    fn sample_doc(width: u32, height: u32) -> Document {
        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let pixels = photo(width, height);
        let image = Stream::new(
            dictionary! {
                "Type" => "XObject",
                "Subtype" => "Image",
                "Width" => width as i64,
                "Height" => height as i64,
                "ColorSpace" => "DeviceRGB",
                "BitsPerComponent" => 8,
                "Filter" => "FlateDecode",
            },
            {
                // Level 1, like a careless generator.
                let mut e = ZlibEncoder::new(Vec::new(), Compression::fast());
                e.write_all(&pixels).unwrap();
                e.finish().unwrap()
            },
        );
        let image_id = doc.add_object(image);

        let font_id = doc.add_object(dictionary! {
            "Type" => "Font",
            "Subtype" => "Type1",
            "BaseFont" => "Helvetica",
        });
        let resources_id = doc.add_object(dictionary! {
            "Font" => dictionary! { "F1" => font_id },
            "XObject" => dictionary! { "Im1" => image_id },
        });
        // Uncompressed content, so the lossless pass has something to do.
        let content =
            b"q 612 0 0 792 0 0 cm /Im1 Do Q BT /F1 24 Tf 72 720 Td (Hello CortX) Tj ET".to_vec();
        let content_id = doc.add_object(Stream::new(dictionary! {}, content));
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "Contents" => content_id,
            "Resources" => resources_id,
            "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
        });
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Kids" => vec![page_id.into()],
                "Count" => 1,
            }),
        );
        let catalog_id = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
        let info_id = doc.add_object(dictionary! { "Title" => Object::string_literal("Sample"), "Producer" => Object::string_literal("test") });
        doc.trailer.set("Root", catalog_id);
        doc.trailer.set("Info", info_id);
        doc
    }

    fn options(preset: Preset) -> Options {
        let (dpi, quality) = preset.defaults().unwrap_or((150, 75));
        Options {
            preset,
            max_dpi: dpi,
            jpeg_quality: quality,
            grayscale: false,
            strip_metadata: false,
        }
    }

    fn check(original: &[u8], out: &[u8], result: &PdfCompressResult) -> Document {
        assert_eq!(result.size_before, original.len() as u64);
        assert_eq!(result.size_after, out.len() as u64);
        assert_eq!(result.pages_count, 1);
        let doc = Document::load_mem(out).expect("output loads");
        assert_eq!(doc.get_pages().len(), 1);
        let page = *doc.get_pages().values().next().unwrap();
        let fonts = doc.get_page_fonts(page).unwrap();
        assert!(fonts.contains_key(b"F1".as_slice()), "font kept");
        assert!(String::from_utf8_lossy(&doc.get_page_content(page)).contains("Hello CortX"));
        doc
    }

    #[test]
    fn lossless_never_grows_and_keeps_the_image() {
        let original = sample_pdf(1200, 1500);
        let (out, result) = compress_bytes(&original, &options(Preset::Lossless)).unwrap();
        assert!(out.len() <= original.len());
        assert_eq!(result.images_recompressed, 0);
        let doc = check(&original, &out, &result);
        let page = *doc.get_pages().values().next().unwrap();
        let images = doc.get_page_images(page).unwrap();
        assert_eq!(images.len(), 1);
        assert_eq!((images[0].width, images[0].height), (1200, 1500));
        eprintln!(
            "lossless: {} -> {} bytes",
            result.size_before, result.size_after
        );
    }

    #[test]
    fn lossless_on_an_already_optimised_file_keeps_the_original() {
        let original = sample_pdf(64, 64);
        let (once, _) = compress_bytes(&original, &options(Preset::Lossless)).unwrap();
        let (twice, result) = compress_bytes(&once, &options(Preset::Lossless)).unwrap();
        assert!(twice.len() <= once.len());
        if result.kept_original {
            assert_eq!(twice, once);
        }
    }

    #[test]
    fn balanced_and_strong_shrink_and_downscale() {
        let original = sample_pdf(2400, 3000);
        let mut previous = original.len();
        for (preset, dpi) in [(Preset::Balanced, 150.0), (Preset::Strong, 100.0)] {
            let (out, result) = compress_bytes(&original, &options(preset)).unwrap();
            assert!(!result.kept_original);
            assert!(out.len() < original.len());
            assert!(
                out.len() < previous,
                "{preset:?} is smaller than the preset before"
            );
            previous = out.len();
            assert_eq!(result.images_recompressed, 1);

            let doc = check(&original, &out, &result);
            let page = *doc.get_pages().values().next().unwrap();
            let images = doc.get_page_images(page).unwrap();
            assert_eq!(images.len(), 1);
            // 8.5 × 11 in at the preset's DPI, give or take rounding.
            let expected_h = (11.0 * dpi) as i64;
            assert!(
                (images[0].height - expected_h).abs() <= 2,
                "{preset:?}: {}",
                images[0].height
            );
            assert_eq!(
                images[0].filters.as_deref(),
                Some(&["DCTDecode".to_string()][..])
            );
            eprintln!(
                "{preset:?}: {} -> {} bytes ({:.1}%), image {}x{}",
                result.size_before,
                result.size_after,
                100.0 * (1.0 - result.size_after as f64 / result.size_before as f64),
                images[0].width,
                images[0].height
            );
        }
    }

    #[test]
    fn grayscale_and_metadata_stripping() {
        let original = sample_pdf(1600, 2000);
        let opts = Options {
            grayscale: true,
            strip_metadata: true,
            ..options(Preset::Balanced)
        };
        let (out, result) = compress_bytes(&original, &opts).unwrap();
        let doc = check(&original, &out, &result);
        assert!(!doc.trailer.has(b"Info"));
        let page = *doc.get_pages().values().next().unwrap();
        let images = doc.get_page_images(page).unwrap();
        assert_eq!(images[0].color_space.as_deref(), Some("DeviceGray"));
    }

    #[test]
    fn encrypted_files_are_refused() {
        let mut doc = sample_doc(64, 64);
        // A trailer that declares encryption, which is all the check needs.
        let encrypt_id = doc.add_object(dictionary! {
            "Filter" => "Standard",
            "V" => 2,
            "R" => 3,
            "Length" => 128,
            "O" => Object::string_literal(vec![0u8; 32]),
            "U" => Object::string_literal(vec![0u8; 32]),
            "P" => -4,
        });
        doc.trailer.set("Encrypt", encrypt_id);
        let original = save(doc);
        let error = compress_bytes(&original, &options(Preset::Lossless)).unwrap_err();
        assert!(error.starts_with("encrypted:"), "{error}");
    }

    /// A JPEG drawn through a form XObject that scales it down: the
    /// placement is measured through the form's matrix, and the JPEG is
    /// decoded, downscaled and re-encoded.
    #[test]
    fn jpeg_inside_a_form_is_measured_through_the_form() {
        let mut doc = sample_doc(64, 64);
        let (w, h) = (2000u32, 2000u32);
        let mut jpeg = Vec::new();
        JpegEncoder::new_with_quality(&mut jpeg, 95)
            .encode(&photo(w, h), w, h, ExtendedColorType::Rgb8)
            .unwrap();
        // Under ASCII85 armour, as some generators (ReportLab) write it.
        let jpeg = a85(&jpeg);
        let jpeg_len = jpeg.len();
        let image_id = doc.add_object(Stream::new(
            dictionary! {
                "Type" => "XObject",
                "Subtype" => "Image",
                "Width" => w as i64,
                "Height" => h as i64,
                "ColorSpace" => "DeviceRGB",
                "BitsPerComponent" => 8,
                "Filter" => vec![Object::Name(b"ASCII85Decode".to_vec()), Object::Name(b"DCTDecode".to_vec())],
            },
            jpeg,
        ));
        // Drawn 300 pt wide: half the form's 600-unit square, scaled by 0.5.
        let form_id = doc.add_object(Stream::new(
            dictionary! {
                "Type" => "XObject",
                "Subtype" => "Form",
                "BBox" => vec![0.into(), 0.into(), 600.into(), 600.into()],
                "Matrix" => vec![0.5.into(), 0.into(), 0.into(), 0.5.into(), 0.into(), 0.into()],
                "Resources" => dictionary! { "XObject" => dictionary! { "Photo" => image_id } },
            },
            b"q 600 0 0 600 0 0 cm /Photo Do Q".to_vec(),
        ));
        let page = *doc.get_pages().values().next().unwrap();
        let resources_id = doc
            .get_dictionary(page)
            .unwrap()
            .get(b"Resources")
            .unwrap()
            .as_reference()
            .unwrap();
        let resources = doc.get_dictionary_mut(resources_id).unwrap();
        let xobjects = resources
            .get_mut(b"XObject")
            .unwrap()
            .as_dict_mut()
            .unwrap();
        xobjects.set("Fm1", form_id);
        let contents_id = doc
            .get_dictionary(page)
            .unwrap()
            .get(b"Contents")
            .unwrap()
            .as_reference()
            .unwrap();
        let contents = doc
            .get_object_mut(contents_id)
            .unwrap()
            .as_stream_mut()
            .unwrap();
        let mut content = contents.content.clone();
        content.extend_from_slice(b" q 1 0 0 1 100 100 cm /Fm1 Do Q");
        contents.set_content(content);
        let original = save(doc);

        let (out, result) = compress_bytes(&original, &options(Preset::Balanced)).unwrap();
        assert_eq!(result.images_recompressed, 2);
        let doc = check(&original, &out, &result);
        let image = doc.get_object(image_id).unwrap().as_stream().unwrap();
        let width = image.dict.get(b"Width").unwrap().as_i64().unwrap();
        // 300 pt = 4.17 in, × 150 dpi = 625 px.
        assert!((width - 625).abs() <= 2, "{width}");
        assert!(image.content.len() < jpeg_len / 4);
        eprintln!(
            "jpeg in form: {jpeg_len} -> {} bytes, {w} -> {width} px",
            image.content.len()
        );
    }

    fn a85(data: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        for chunk in data.chunks(4) {
            let mut word = [0u8; 4];
            word[..chunk.len()].copy_from_slice(chunk);
            let mut value = u32::from_be_bytes(word);
            if chunk.len() == 4 && value == 0 {
                out.push(b'z');
                continue;
            }
            let mut digits = [0u8; 5];
            for digit in digits.iter_mut().rev() {
                *digit = (value % 85) as u8 + 33;
                value /= 85;
            }
            out.extend_from_slice(&digits[..chunk.len() + 1]);
        }
        out.extend_from_slice(b"~>");
        out
    }

    /// A diagram (flat colours) is downscaled less and stays lossless.
    #[test]
    fn diagrams_stay_lossless_at_twice_the_resolution() {
        let mut doc = sample_doc(64, 64);
        let (w, h) = (2400u32, 3000u32);
        let colors = [
            [255u8, 255, 255],
            [20, 90, 200],
            [230, 60, 40],
            [30, 30, 30],
        ];
        let mut pixels = Vec::with_capacity((w * h * 3) as usize);
        for y in 0..h {
            for x in 0..w {
                let block = (x * 2 / w + (y * 2 / h) * 2) as usize;
                // A one-pixel grid, like table rules.
                let color = if x % 100 == 0 || y % 100 == 0 {
                    colors[3]
                } else {
                    colors[block % 3]
                };
                pixels.extend_from_slice(&color);
            }
        }
        let image_id = doc.add_object(Stream::new(
            dictionary! {
                "Type" => "XObject",
                "Subtype" => "Image",
                "Width" => w as i64,
                "Height" => h as i64,
                "ColorSpace" => "DeviceRGB",
                "BitsPerComponent" => 8,
            },
            pixels,
        ));
        let page = *doc.get_pages().values().next().unwrap();
        let resources_id = doc
            .get_dictionary(page)
            .unwrap()
            .get(b"Resources")
            .unwrap()
            .as_reference()
            .unwrap();
        let resources = doc.get_dictionary_mut(resources_id).unwrap();
        resources
            .get_mut(b"XObject")
            .unwrap()
            .as_dict_mut()
            .unwrap()
            .set("Gr", image_id);
        let contents_id = doc
            .get_dictionary(page)
            .unwrap()
            .get(b"Contents")
            .unwrap()
            .as_reference()
            .unwrap();
        let contents = doc
            .get_object_mut(contents_id)
            .unwrap()
            .as_stream_mut()
            .unwrap();
        let mut content = contents.content.clone();
        // Half the page: 306 × 396 pt.
        content.extend_from_slice(b" q 306 0 0 396 0 0 cm /Gr Do Q");
        contents.set_content(content);
        let original = save(doc);

        let (out, result) = compress_bytes(&original, &options(Preset::Balanced)).unwrap();
        let doc = check(&original, &out, &result);
        let image = doc.get_object(image_id).unwrap().as_stream().unwrap();
        let width = image.dict.get(b"Width").unwrap().as_i64().unwrap();
        let height = image.dict.get(b"Height").unwrap().as_i64().unwrap();
        // 5.5 in tall at 2 × 150 dpi.
        assert!((height - 1650).abs() <= 2, "{height}");
        assert_eq!(
            image.dict.get(b"Filter").unwrap().as_name().unwrap(),
            b"FlateDecode"
        );
        let plain = image.get_plain_content().unwrap();
        assert_eq!(plain.len(), (width * height * 3) as usize);
        // The middle of the top-left block comes back exactly.
        let (x, y) = (width as usize / 4 + 7, height as usize / 4 + 7);
        let at = (y * width as usize + x) * 3;
        assert_eq!(&plain[at..at + 3], &colors[0]);
        eprintln!(
            "diagram: {} -> {} bytes, {w}x{h} -> {width}x{height}",
            result.size_before, result.size_after
        );
    }

    /// Manual check on real files: `PDF_COMPRESS_SAMPLES=a.pdf:b.pdf cargo
    /// test -p cortx-app --lib pdf_compress -- --ignored --nocapture` writes
    /// `a.<preset>.pdf` next to each one.
    #[test]
    #[ignore]
    fn real_files_from_env() {
        let Ok(samples) = std::env::var("PDF_COMPRESS_SAMPLES") else {
            return;
        };
        for path in samples.split(':').filter(|p| !p.is_empty()) {
            for preset in [Preset::Lossless, Preset::Balanced, Preset::Strong] {
                let input = Path::new(path);
                let output = input.with_extension(format!("{preset:?}.pdf").to_lowercase());
                let started = std::time::Instant::now();
                let result = compress_file(input, &output, &options(preset));
                eprintln!("{path} {preset:?}: {result:?} in {:?}", started.elapsed());
            }
        }
    }

    #[test]
    fn garbage_is_an_error_not_a_panic() {
        assert!(compress_bytes(b"not a pdf at all", &options(Preset::Balanced)).is_err());
    }
}
