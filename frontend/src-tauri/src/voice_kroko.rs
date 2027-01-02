//! Kroko's free models come in a file of their own: a small JSON header, three
//! ONNX graphs with quantized weights, the list of tokens. audio.cpp reads the
//! weights by their names in the original model, as safetensors. This puts one
//! into the other, once, the first time the model is loaded: what audio.cpp's
//! own converter does (`tools/gguf/kroko_asr/kroko_asr_onnx_extract.py`,
//! Apache-2.0), without Python.

use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

type Result<T> = std::result::Result<T, String>;

/// The folder audio.cpp loads for the package at `file`, made if it is not there.
pub fn native(file: &Path) -> Result<PathBuf> {
    let dir = file.with_file_name("native");
    if dir.join("config.json").is_file() {
        return Ok(dir);
    }
    let e = |e: std::io::Error| format!("{}: {e}", file.display());
    let making = file.with_file_name("native.part");
    let _ = std::fs::remove_dir_all(&making);
    std::fs::create_dir_all(&making).map_err(e)?;
    let made = convert(&std::fs::read(file).map_err(e)?)?;
    std::fs::write(making.join("model.safetensors"), made.weights).map_err(e)?;
    std::fs::write(making.join("tokens.txt"), made.tokens).map_err(e)?;
    std::fs::write(making.join("config.json"), made.config.to_string()).map_err(e)?;
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::rename(&making, &dir).map_err(e)?;
    Ok(dir)
}

struct Made {
    weights: Vec<u8>,
    tokens: Vec<u8>,
    config: Value,
}

fn convert(data: &[u8]) -> Result<Made> {
    let mut at = 0;
    let mut block = || -> Result<&[u8]> {
        let size = data.get(at..at + 4).ok_or("The Kroko file is cut short.")?;
        let size = u32::from_le_bytes(size.try_into().unwrap()) as usize;
        let got = data.get(at + 4..at + 4 + size).ok_or("The Kroko file is cut short.")?;
        at += 4 + size;
        Ok(got)
    };
    let header: Value = serde_json::from_slice(block()?).map_err(|e| format!("Not a Kroko file: {e}"))?;
    if header["free"] != true {
        return Err("Only Kroko's free models can be used.".into());
    }
    let (encoder, decoder, joiner, tokens) = (Graph::read(block()?)?, Graph::read(block()?)?, Graph::read(block()?)?, block()?.to_vec());
    let layers: Vec<String> = [2usize, 2, 4, 5, 4, 2]
        .iter()
        .enumerate()
        .flat_map(|(stack, n)| (0..*n).map(move |i| if stack == 0 { format!("encoder.encoders.0.layers.{i}") } else { format!("encoder.encoders.{stack}.encoder.layers.{i}") }))
        .collect();
    let mut all = BTreeMap::new();
    weights(&encoder, "encoder", Some(&layers), &mut all)?;
    weights(&decoder, "decoder", None, &mut all)?;
    weights(&joiner, "joiner", None, &mut all)?;
    let config = config(&header, &encoder, &decoder)?;
    Ok(Made { weights: safetensors(&all), tokens, config })
}

// --- the weights, under their names ---

fn weights(g: &Graph, space: &str, layers: Option<&[String]>, out: &mut BTreeMap<String, Tensor>) -> Result<()> {
    let mut found: HashMap<String, Tensor> = HashMap::new();
    let mut helpers: HashSet<&str> = HashSet::new();
    let mut by_input: HashMap<&str, Vec<usize>> = HashMap::new();
    let mut made_by: HashMap<&str, usize> = HashMap::new();
    for (i, n) in g.nodes.iter().enumerate() {
        n.input.iter().for_each(|x| by_input.entry(x).or_default().push(i));
        n.output.iter().for_each(|x| {
            made_by.insert(x, i);
        });
    }
    let mut unnamed = layers.unwrap_or_default().iter();
    for (i, n) in g.nodes.iter().enumerate() {
        match n.op.as_str() {
            "MatMulInteger" if n.input.len() >= 4 => {
                let (weight, zero) = (&n.input[1], &n.input[3]);
                let scale = format!("{}_scale", weight.strip_suffix("_quantized").unwrap_or(weight));
                let (scale, _) = g.tensors.get_key_value(&scale).ok_or_else(|| format!("'{weight}' has no scale."))?;
                // Here [in, out]; there [out, in].
                let value = plain(g, weight, scale, zero)?.transposed()?;
                helpers.extend([weight.as_str(), zero, scale]);
                let name = match bias_after(g, i, &by_input) {
                    Some(bias) => format!("{}.weight", bias.strip_suffix(".bias").unwrap_or(bias)),
                    None => format!("{}.self_attn_weights.linear_pos.weight", unnamed.next().ok_or_else(|| format!("'{weight}' cannot be named."))?),
                };
                if found.insert(name.clone(), value).is_some() {
                    return Err(format!("'{name}' is there twice."));
                }
            }
            "DequantizeLinear" if n.input.len() >= 3 => {
                let (mut weight, scale, zero) = (&n.input[0], &n.input[1], &n.input[2]);
                helpers.extend([weight.as_str(), scale, zero]);
                if let Some(from) = made_by.get(weight.as_str()).map(|p| &g.nodes[*p]).filter(|p| p.op == "Gather").and_then(|p| p.input.first()) {
                    if !g.tensors.contains_key(weight) && g.tensors.contains_key(from) {
                        weight = from;
                        helpers.insert(from);
                    }
                }
                if [weight, scale, zero].iter().all(|x| g.tensors.contains_key(*x)) {
                    found.insert(weight.strip_suffix("_quantized").unwrap_or(weight).to_string(), plain(g, weight, scale, zero)?);
                }
            }
            _ => {}
        }
    }
    if layers.is_some() {
        if let Some(missing) = unnamed.next() {
            return Err(format!("'{missing}' has no positional weight."));
        }
        folded(g, &mut found)?;
    }
    for (name, t) in &g.tensors {
        if !helpers.contains(name.as_str()) && !name.starts_with("onnx::MatMul_") {
            let mut t = t.clone();
            if t.dims.is_empty() {
                t.dims.push(1);
            }
            out.insert(format!("{space}.{name}"), t);
        }
    }
    out.extend(found.into_iter().map(|(name, t)| (format!("{space}.{name}"), t)));
    Ok(())
}

/// What the export folded into nameless constants: the weights of the
/// downsamplers, the edge scales of the convolutions.
fn folded(g: &Graph, found: &mut HashMap<String, Tensor>) -> Result<()> {
    let down: Vec<&Tensor> = g
        .nodes
        .iter()
        .filter(|n| n.op == "Mul" && (n.name.starts_with("/downsample") || n.name.contains("/downsample/") || n.name.contains("/downsample_output/")))
        .filter_map(|n| g.tensors.get(n.input.get(1)?))
        .filter(|t| t.dims.len() == 3 && t.dims[1..] == [1, 1])
        .collect();
    if down.len() != 6 {
        return Err(format!("6 downsamplers were expected, not {}.", down.len()));
    }
    for (i, t) in down.iter().enumerate() {
        let name = if i < 5 { format!("encoder.encoders.{}.downsample.weights", i + 1) } else { "encoder.downsample_output.weights".into() };
        found.insert(name, Tensor::floats(vec![t.dims[0]], t.as_floats()?));
    }
    let mut scales = 0;
    for (i, n) in g.nodes.iter().enumerate().filter(|(_, n)| n.op == "Conv") {
        let Some(base) = n.input.get(1).and_then(|w| w.strip_suffix(".chunkwise_conv.weight")).filter(|b| b.ends_with(".depthwise_conv")) else { continue };
        let w = &g.tensors.get(&n.input[1]).ok_or_else(|| format!("'{}' is missing.", n.input[1]))?.dims;
        let shape = [w[0], *w.get(2).ok_or("An unexpected convolution.")?];
        let mut sides: Vec<&String> = Vec::new();
        for x in g.nodes[i + 1..(i + 13).min(g.nodes.len())].iter().flat_map(|n| &n.input) {
            if g.tensors.get(x).is_some_and(|t| t.dims == shape) && !sides.contains(&x) {
                sides.push(x);
            }
        }
        let [left, right] = sides[..] else { return Err(format!("The edge scales of '{base}' are not there.")) };
        for (side, from) in [("left", left), ("right", right)] {
            found.insert(format!("{base}.chunk_scale_{side}"), Tensor::floats(shape.to_vec(), g.tensors[from].as_floats()?));
        }
        scales += 1;
    }
    if scales != 38 {
        return Err(format!("38 convolutions were expected, not {scales}."));
    }
    Ok(())
}

/// The bias added to what a node gives, a few nodes further: it has the name.
fn bias_after<'a>(g: &'a Graph, from: usize, by_input: &HashMap<&str, Vec<usize>>) -> Option<&'a str> {
    let mut front: Vec<&str> = g.nodes[from].output.iter().map(String::as_str).collect();
    let mut seen = HashSet::new();
    for _ in 0..5 {
        let mut next = Vec::new();
        for i in front.iter().filter_map(|x| by_input.get(x)).flatten() {
            if !seen.insert(*i) {
                continue;
            }
            let n = &g.nodes[*i];
            if n.op == "Add" {
                if let Some(bias) = n.input.iter().find(|x| g.tensors.contains_key(*x)) {
                    return Some(bias);
                }
            }
            next.extend(n.output.iter().map(String::as_str));
        }
        front = next;
    }
    None
}

/// (quantized - zero) × scale
fn plain(g: &Graph, weight: &str, scale: &str, zero: &str) -> Result<Tensor> {
    let get = |x: &str| g.tensors.get(x).ok_or_else(|| format!("'{x}' is missing."));
    let (w, s, z) = (get(weight)?, get(scale)?.as_floats()?, get(zero)?.as_floats()?);
    let last = w.dims.last().copied().unwrap_or(1);
    if s.is_empty() || z.is_empty() || [s.len(), z.len()].iter().any(|n| *n != 1 && *n != last) {
        return Err(format!("'{weight}' is quantized in an unexpected way."));
    }
    let values = w.as_floats()?.iter().enumerate().map(|(i, q)| (q - z[i % z.len()]) * s[i % s.len()]).collect();
    Ok(Tensor::floats(w.dims.clone(), values))
}

fn config(header: &Value, encoder: &Graph, decoder: &Graph) -> Result<Value> {
    let text = |g: &Graph, key: &str| g.about.get(key).cloned().ok_or_else(|| format!("'{key}' is missing."));
    let number = |g: &Graph, key: &str| text(g, key)?.trim().parse::<i64>().map_err(|e| format!("{key}: {e}"));
    let numbers = |key: &str| text(encoder, key)?.split(',').map(|x| x.trim().parse::<i64>().map_err(|e| format!("{key}: {e}"))).collect::<Result<Vec<_>>>();
    let context = numbers("left_context_len")?;
    if context.iter().any(|n| *n <= 0 || context[0] % n != 0) {
        return Err("Unexpected left contexts.".into());
    }
    Ok(json!({
        "model_type": encoder.about.get("model_type").map_or("zipformer2", String::as_str),
        "sample_rate": 16000, "feature_dim": 80, "frame_length_ms": 25.0, "frame_shift_ms": 10.0,
        "dither": 0.0, "snip_edges": false, "normalize_samples": true,
        "chunk_size": number(encoder, "T")?, "chunk_shift": number(encoder, "decode_chunk_len")?, "subsampling_factor": 4,
        "encoder_dims": numbers("encoder_dims")?, "query_head_dims": numbers("query_head_dims")?,
        "value_head_dims": numbers("value_head_dims")?, "num_heads": numbers("num_heads")?,
        "num_encoder_layers": numbers("num_encoder_layers")?, "cnn_module_kernels": numbers("cnn_module_kernels")?,
        "downsampling_factors": context.iter().map(|n| context[0] / n).collect::<Vec<_>>(), "left_context_len": context,
        "vocab_size": number(decoder, "vocab_size")?, "context_size": number(decoder, "context_size")?, "blank_id": 0, "unk_id": 2,
        "audiocpp_family": "kroko_asr", "variant": "Kroko-Community-Streaming",
        "language": header.get("language").cloned().unwrap_or_else(|| json!({})), "package_id": header.get("id").cloned().unwrap_or_else(|| json!("")),
        "source_format": "kroko-free-data",
    }))
}

// --- tensors ---

#[derive(Clone, PartialEq, Debug)]
struct Tensor {
    dims: Vec<usize>,
    /// As safetensors names it, and the bytes of one value.
    kind: (&'static str, usize),
    bytes: Vec<u8>,
}

impl Tensor {
    fn floats(dims: Vec<usize>, values: Vec<f32>) -> Self {
        Self { dims, kind: ("F32", 4), bytes: values.iter().flat_map(|v| v.to_le_bytes()).collect() }
    }

    fn as_floats(&self) -> Result<Vec<f32>> {
        Ok(match self.kind.0 {
            "F32" => self.bytes.chunks_exact(4).map(|b| f32::from_le_bytes(b.try_into().unwrap())).collect(),
            "U8" => self.bytes.iter().map(|b| *b as f32).collect(),
            "I8" => self.bytes.iter().map(|b| *b as i8 as f32).collect(),
            other => return Err(format!("A weight of an unexpected kind ({other}).")),
        })
    }

    fn transposed(&self) -> Result<Self> {
        let [rows, columns] = self.dims[..] else { return Err("A weight of an unexpected shape.".into()) };
        let from = self.as_floats()?;
        Ok(Self::floats(vec![columns, rows], (0..rows * columns).map(|i| from[(i % rows) * columns + i / rows]).collect()))
    }
}

fn safetensors(all: &BTreeMap<String, Tensor>) -> Vec<u8> {
    // The widest first: each stays aligned.
    let mut order: Vec<_> = all.iter().collect();
    order.sort_by_key(|(_, t)| std::cmp::Reverse(t.kind.1));
    let mut head = serde_json::Map::from_iter([("__metadata__".to_string(), json!({ "format": "pt", "source": "Banafo/Kroko-ASR", "audiocpp_family": "kroko_asr" }))]);
    let mut at = 0;
    for (name, t) in &order {
        head.insert(name.to_string(), json!({ "dtype": t.kind.0, "shape": t.dims, "data_offsets": [at, at + t.bytes.len()] }));
        at += t.bytes.len();
    }
    let mut head = Value::Object(head).to_string().into_bytes();
    head.resize(head.len().next_multiple_of(8), b' ');
    let mut out = Vec::with_capacity(8 + head.len() + at);
    out.extend_from_slice(&(head.len() as u64).to_le_bytes());
    out.extend_from_slice(&head);
    order.iter().for_each(|(_, t)| out.extend_from_slice(&t.bytes));
    out
}

// --- ONNX: protobuf, only what is needed of it ---

#[derive(Default)]
struct Node {
    input: Vec<String>,
    output: Vec<String>,
    name: String,
    op: String,
}

#[derive(Default)]
struct Graph {
    nodes: Vec<Node>,
    tensors: HashMap<String, Tensor>,
    about: HashMap<String, String>,
}

enum Field<'a> {
    Number(u64),
    Bytes(&'a [u8]),
}

fn varint(b: &[u8], at: &mut usize) -> Result<u64> {
    let mut n = 0u64;
    for shift in (0..64).step_by(7) {
        let byte = *b.get(*at).ok_or("The ONNX graph is cut short.")?;
        *at += 1;
        n |= ((byte & 0x7f) as u64) << shift;
        if byte < 0x80 {
            return Ok(n);
        }
    }
    Err("The ONNX graph does not read.".into())
}

fn fields(b: &[u8]) -> Result<Vec<(u64, Field<'_>)>> {
    let (mut at, mut out) = (0, Vec::new());
    while at < b.len() {
        let key = varint(b, &mut at)?;
        let size = match key & 7 {
            0 => {
                out.push((key >> 3, Field::Number(varint(b, &mut at)?)));
                continue;
            }
            1 => 8,
            2 => varint(b, &mut at)? as usize,
            5 => 4,
            _ => return Err("The ONNX graph does not read.".into()),
        };
        let end = at.checked_add(size).filter(|e| *e <= b.len()).ok_or("The ONNX graph is cut short.")?;
        out.push((key >> 3, Field::Bytes(&b[at..end])));
        at = end;
    }
    Ok(out)
}

fn text(b: &[u8]) -> String {
    String::from_utf8_lossy(b).into_owned()
}

impl Graph {
    fn read(b: &[u8]) -> Result<Self> {
        let mut g = Self::default();
        for (n, f) in fields(b)? {
            match (n, f) {
                (7, Field::Bytes(graph)) => {
                    for (n, f) in fields(graph)? {
                        match (n, f) {
                            (1, Field::Bytes(b)) => g.nodes.push(node(b)?),
                            (5, Field::Bytes(b)) => {
                                let (name, t) = tensor(b)?;
                                g.tensors.insert(name, t);
                            }
                            _ => {}
                        }
                    }
                }
                (14, Field::Bytes(pair)) => {
                    let (mut key, mut value) = (String::new(), String::new());
                    for (n, f) in fields(pair)? {
                        match (n, f) {
                            (1, Field::Bytes(b)) => key = text(b),
                            (2, Field::Bytes(b)) => value = text(b),
                            _ => {}
                        }
                    }
                    g.about.insert(key, value);
                }
                _ => {}
            }
        }
        Ok(g)
    }
}

fn node(b: &[u8]) -> Result<Node> {
    let mut out = Node::default();
    for (n, f) in fields(b)? {
        match (n, f) {
            (1, Field::Bytes(b)) => out.input.push(text(b)),
            (2, Field::Bytes(b)) => out.output.push(text(b)),
            (3, Field::Bytes(b)) => out.name = text(b),
            (4, Field::Bytes(b)) => out.op = text(b),
            _ => {}
        }
    }
    Ok(out)
}

fn tensor(b: &[u8]) -> Result<(String, Tensor)> {
    let (mut name, mut dims, mut kind, mut raw, mut listed) = (String::new(), Vec::new(), 0, None, Vec::new());
    for (n, f) in fields(b)? {
        match (n, f) {
            (1, Field::Number(d)) => dims.push(d as usize),
            (1, Field::Bytes(b)) => {
                let mut at = 0;
                while at < b.len() {
                    dims.push(varint(b, &mut at)? as usize);
                }
            }
            (2, Field::Number(k)) => kind = k,
            (8, Field::Bytes(b)) => name = text(b),
            (9, Field::Bytes(b)) => raw = Some(b.to_vec()),
            // Values listed one by one: numbers, or floats as they are.
            (4 | 5 | 7, f) => listed.push((n, f)),
            _ => {}
        }
    }
    let kind = match kind {
        1 => ("F32", 4),
        2 => ("U8", 1),
        3 => ("I8", 1),
        6 => ("I32", 4),
        7 => ("I64", 8),
        9 => ("BOOL", 1),
        11 => ("F64", 8),
        other => return Err(format!("'{name}' is of an unexpected kind ({other}).")),
    };
    let bytes = match raw {
        Some(b) => b,
        None => {
            let mut out = Vec::new();
            let mut put = |v: u64| out.extend_from_slice(&v.to_le_bytes()[..kind.1]);
            for (n, f) in listed {
                match f {
                    Field::Number(v) => put(v),
                    Field::Bytes(b) if n == 4 => b.chunks_exact(4).for_each(|c| put(u32::from_le_bytes(c.try_into().unwrap()) as u64)),
                    Field::Bytes(b) => {
                        let mut at = 0;
                        while at < b.len() {
                            put(varint(b, &mut at)?);
                        }
                    }
                }
            }
            out
        }
    };
    if bytes.len() != dims.iter().product::<usize>() * kind.1 {
        return Err(format!("'{name}' is not whole."));
    }
    Ok((name, Tensor { dims, kind, bytes }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_tensor_is_read_whichever_way_it_is_written() {
        // dims [2], kind FLOAT, name "x", floats listed; then raw.
        let mut listed = vec![0x08, 2, 0x10, 1, 0x42, 1, b'x', 0x22, 8];
        listed.extend([1.0f32, -2.0].iter().flat_map(|v| v.to_le_bytes()));
        let mut raw = vec![0x0a, 1, 2, 0x10, 1, 0x42, 1, b'x', 0x4a, 8];
        raw.extend([1.0f32, -2.0].iter().flat_map(|v| v.to_le_bytes()));
        let (name, t) = tensor(&listed).unwrap();
        assert_eq!((name.as_str(), t.as_floats().unwrap()), ("x", vec![1.0, -2.0]));
        assert_eq!(tensor(&raw).unwrap().1, t);
        assert!(tensor(&raw[..raw.len() - 1]).is_err());
    }

    #[test]
    fn rows_become_columns() {
        let t = Tensor::floats(vec![2, 3], vec![1.0, 2.0, 3.0, 4.0, 5.0, 6.0]).transposed().unwrap();
        assert_eq!((t.dims.clone(), t.as_floats().unwrap()), (vec![3, 2], vec![1.0, 4.0, 2.0, 5.0, 3.0, 6.0]));
    }

    /// The same as audio.cpp's converter, value for value:
    /// `KROKO_DATA` (the package), `KROKO_NATIVE` (the folder it made).
    #[test]
    #[ignore]
    fn as_the_python_converter() {
        let made = convert(&std::fs::read(std::env::var("KROKO_DATA").unwrap()).unwrap()).unwrap();
        let want = PathBuf::from(std::env::var("KROKO_NATIVE").unwrap());
        let read = |b: &[u8]| -> BTreeMap<String, (Value, Vec<u8>)> {
            let n = u64::from_le_bytes(b[..8].try_into().unwrap()) as usize;
            let head: Value = serde_json::from_slice(&b[8..8 + n]).unwrap();
            let at = |v: &Value| v.as_u64().unwrap() as usize + 8 + n;
            head.as_object().unwrap().iter().filter(|(k, _)| *k != "__metadata__").map(|(k, v)| (k.clone(), (json!([v["dtype"], v["shape"]]), b[at(&v["data_offsets"][0])..at(&v["data_offsets"][1])].to_vec()))).collect()
        };
        let (ours, theirs) = (read(&made.weights), read(&std::fs::read(want.join("model.safetensors")).unwrap()));
        assert_eq!(ours.keys().collect::<Vec<_>>(), theirs.keys().collect::<Vec<_>>());
        for (k, v) in &ours {
            assert!(v == &theirs[k], "{k}: {} / {}", v.0, theirs[k].0);
        }
        let config: Value = serde_json::from_slice(&std::fs::read(want.join("config.json")).unwrap()).unwrap();
        assert_eq!(made.config, config);
        assert_eq!(made.tokens, std::fs::read(want.join("tokens.txt")).unwrap());
    }
}
