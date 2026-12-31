//! Direct3D 11 for the drawing, DirectComposition to put it on the desktop:
//! two small surfaces (the rabbit, the effects) that move with the pointer
//! inside one window as large as all the screens. Windows only recomposes
//! what those surfaces cover.

use std::ffi::c_void;
use std::mem::size_of;
use std::sync::OnceLock;

use windows::core::{s, Interface, Result, PCSTR};
use windows::Win32::Foundation::{HMODULE, HWND, TRUE};
use windows::Win32::Graphics::Direct3D::Fxc::{D3DCompile, D3DCOMPILE_OPTIMIZATION_LEVEL1};
use windows::Win32::Graphics::Direct3D::{
    ID3DBlob, D3D_DRIVER_TYPE, D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP, D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST,
    D3D_PRIMITIVE_TOPOLOGY_TRIANGLESTRIP,
};
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::DirectComposition::{
    DCompositionCreateDevice, IDCompositionDevice, IDCompositionTarget, IDCompositionVisual,
};
use windows::Win32::Graphics::Dxgi::Common::{
    DXGI_ALPHA_MODE_PREMULTIPLIED, DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_FORMAT_R32G32B32A32_FLOAT, DXGI_SAMPLE_DESC,
};
use windows::Win32::Graphics::Dxgi::*;

use crate::config::{rgb, COATS};
use crate::sim::{Kind, Pose, Sim};

/// Side of the effects' surface, at scale 1.
pub const FX_SIDE: f32 = 1024.0;
/// The rabbit's surface at scale 1, and where its feet are in it.
pub const BUNNY_SIZE: [f32; 2] = [184.0, 232.0];
pub const BUNNY_FEET: [f32; 2] = [92.0, 188.0];
const MAX_SHAPES: usize = 700;

/// One quad of `fx.hlsl`.
#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct Shape {
    pub rect: [f32; 4],
    pub p: [f32; 4],
    pub q: [f32; 4],
    pub col: [f32; 4],
    pub kind: [f32; 4],
}

fn bytes_of<T>(v: &[T]) -> &[u8] {
    // Plain floats, no padding.
    unsafe { std::slice::from_raw_parts(v.as_ptr() as *const u8, std::mem::size_of_val(v)) }
}

/// The compiled shaders: a second or two of work, done once for every device.
struct Code {
    bunny: [Vec<u8>; 2],
    fx: [Vec<u8>; 2],
}

fn code() -> Result<&'static Code> {
    static CODE: OnceLock<Result<Code>> = OnceLock::new();
    let both = |source: &str| -> Result<[Vec<u8>; 2]> {
        Ok([compile(source, s!("vs"), s!("vs_5_0"))?, compile(source, s!("ps"), s!("ps_5_0"))?])
    };
    CODE.get_or_init(|| Ok(Code { bunny: both(include_str!("bunny.hlsl"))?, fx: both(include_str!("fx.hlsl"))? }))
        .as_ref()
        .map_err(Clone::clone)
}

fn compile(source: &str, entry: PCSTR, target: PCSTR) -> Result<Vec<u8>> {
    let mut code: Option<ID3DBlob> = None;
    let mut errors: Option<ID3DBlob> = None;
    let r = unsafe {
        D3DCompile(
            source.as_ptr() as *const c_void,
            source.len(),
            PCSTR::null(),
            None,
            None,
            entry,
            target,
            D3DCOMPILE_OPTIMIZATION_LEVEL1,
            0,
            &mut code,
            Some(&mut errors),
        )
    };
    if let (Err(_), Some(e)) = (&r, &errors) {
        let text = unsafe { std::slice::from_raw_parts(e.GetBufferPointer() as *const u8, e.GetBufferSize()) };
        eprintln!("shader: {}", String::from_utf8_lossy(text));
    }
    r?;
    let code = code.ok_or_else(windows::core::Error::from_win32)?;
    Ok(unsafe { std::slice::from_raw_parts(code.GetBufferPointer() as *const u8, code.GetBufferSize()) }.to_vec())
}

/// A surface to draw on: a swap chain on the desktop, or a texture for the tests.
pub struct Surface {
    pub visual: Option<IDCompositionVisual>,
    chain: Option<IDXGISwapChain1>,
    texture: Option<ID3D11Texture2D>,
    pub size: [u32; 2],
    pub shown: bool,
}

pub struct Gpu {
    device: ID3D11Device,
    ctx: ID3D11DeviceContext,
    comp: Option<(IDCompositionDevice, IDCompositionTarget, IDCompositionVisual)>,
    bunny: (ID3D11VertexShader, ID3D11PixelShader),
    fx: (ID3D11VertexShader, ID3D11PixelShader, ID3D11InputLayout),
    params: ID3D11Buffer,
    shapes: ID3D11Buffer,
    over: ID3D11BlendState,
    /// The ribbon's pieces overlap: the strongest wins instead of adding up.
    strongest: ID3D11BlendState,
    raster: ID3D11RasterizerState,
    sampler: ID3D11SamplerState,
    pointer: Option<ID3D11ShaderResourceView>,
    /// No graphics card: the processor draws, so less often.
    pub software: bool,
}

impl Gpu {
    pub fn new(window: Option<HWND>) -> Result<Self> {
        Self::with(window, D3D_DRIVER_TYPE_HARDWARE).or_else(|_| Self::with(window, D3D_DRIVER_TYPE_WARP))
    }

    fn with(window: Option<HWND>, driver: D3D_DRIVER_TYPE) -> Result<Self> {
        unsafe {
            let (mut device, mut ctx) = (None, None);
            D3D11CreateDevice(
                None,
                driver,
                HMODULE::default(),
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                None,
                D3D11_SDK_VERSION,
                Some(&mut device),
                None,
                Some(&mut ctx),
            )?;
            let (device, ctx) = (device.unwrap(), ctx.unwrap());
            let dxgi: IDXGIDevice = device.cast()?;
            // Drawing the rabbit never comes before the app in front.
            let _ = dxgi.SetGPUThreadPriority(-3);
            // Windows' own fallback also answers as "hardware".
            let software = driver == D3D_DRIVER_TYPE_WARP || dxgi.GetAdapter()?.GetDesc()?.VendorId == 0x1414;

            let comp = match window {
                Some(hwnd) => {
                    let dev: IDCompositionDevice = DCompositionCreateDevice(&dxgi)?;
                    let target = dev.CreateTargetForHwnd(hwnd, true)?;
                    let root = dev.CreateVisual()?;
                    target.SetRoot(&root)?;
                    Some((dev, target, root))
                }
                None => None,
            };

            let code = code()?;
            let [v, p] = &code.bunny;
            let (mut vs, mut ps) = (None, None);
            device.CreateVertexShader(v, None, Some(&mut vs))?;
            device.CreatePixelShader(p, None, Some(&mut ps))?;
            let bunny = (vs.unwrap(), ps.unwrap());

            let [v, p] = &code.fx;
            let (mut vs, mut ps, mut layout) = (None, None, None);
            device.CreateVertexShader(v, None, Some(&mut vs))?;
            device.CreatePixelShader(p, None, Some(&mut ps))?;
            let names = [s!("RECT"), s!("PARAMS"), s!("MORE"), s!("COLOR"), s!("KIND")];
            let elements: Vec<_> = names
                .iter()
                .enumerate()
                .map(|(n, name)| D3D11_INPUT_ELEMENT_DESC {
                    SemanticName: *name,
                    SemanticIndex: 0,
                    Format: DXGI_FORMAT_R32G32B32A32_FLOAT,
                    InputSlot: 0,
                    AlignedByteOffset: n as u32 * 16,
                    InputSlotClass: D3D11_INPUT_PER_INSTANCE_DATA,
                    InstanceDataStepRate: 1,
                })
                .collect();
            device.CreateInputLayout(&elements, v, Some(&mut layout))?;
            let fx = (vs.unwrap(), ps.unwrap(), layout.unwrap());

            let buffer = |bytes: usize, bind: D3D11_BIND_FLAG| -> Result<ID3D11Buffer> {
                let desc = D3D11_BUFFER_DESC {
                    ByteWidth: bytes as u32,
                    Usage: D3D11_USAGE_DYNAMIC,
                    BindFlags: bind.0 as u32,
                    CPUAccessFlags: D3D11_CPU_ACCESS_WRITE.0 as u32,
                    ..Default::default()
                };
                let mut b = None;
                device.CreateBuffer(&desc, None, Some(&mut b))?;
                Ok(b.unwrap())
            };
            let blend = |source: D3D11_BLEND, dest: D3D11_BLEND, op: D3D11_BLEND_OP| -> Result<ID3D11BlendState> {
                let mut desc = D3D11_BLEND_DESC::default();
                desc.RenderTarget[0] = D3D11_RENDER_TARGET_BLEND_DESC {
                    BlendEnable: TRUE,
                    SrcBlend: source,
                    DestBlend: dest,
                    BlendOp: op,
                    SrcBlendAlpha: source,
                    DestBlendAlpha: dest,
                    BlendOpAlpha: op,
                    RenderTargetWriteMask: D3D11_COLOR_WRITE_ENABLE_ALL.0 as u8,
                };
                let mut b = None;
                device.CreateBlendState(&desc, Some(&mut b))?;
                Ok(b.unwrap())
            };
            let mut raster = None;
            device.CreateRasterizerState(
                &D3D11_RASTERIZER_DESC {
                    FillMode: D3D11_FILL_SOLID,
                    CullMode: D3D11_CULL_NONE,
                    DepthClipEnable: TRUE,
                    ..Default::default()
                },
                Some(&mut raster),
            )?;
            let mut sampler = None;
            device.CreateSamplerState(
                &D3D11_SAMPLER_DESC {
                    Filter: D3D11_FILTER_MIN_MAG_MIP_LINEAR,
                    AddressU: D3D11_TEXTURE_ADDRESS_CLAMP,
                    AddressV: D3D11_TEXTURE_ADDRESS_CLAMP,
                    AddressW: D3D11_TEXTURE_ADDRESS_CLAMP,
                    MaxLOD: f32::MAX,
                    ..Default::default()
                },
                Some(&mut sampler),
            )?;
            Ok(Self {
                params: buffer(256, D3D11_BIND_CONSTANT_BUFFER)?,
                shapes: buffer(size_of::<Shape>() * MAX_SHAPES, D3D11_BIND_VERTEX_BUFFER)?,
                over: blend(D3D11_BLEND_ONE, D3D11_BLEND_INV_SRC_ALPHA, D3D11_BLEND_OP_ADD)?,
                strongest: blend(D3D11_BLEND_ONE, D3D11_BLEND_ONE, D3D11_BLEND_OP_MAX)?,
                raster: raster.unwrap(),
                sampler: sampler.unwrap(),
                pointer: None,
                software,
                device,
                ctx,
                comp,
                bunny,
                fx,
            })
        }
    }

    pub fn surface(&self, size: [u32; 2]) -> Result<Surface> {
        unsafe {
            let Some((comp, _, root)) = &self.comp else {
                let desc = D3D11_TEXTURE2D_DESC {
                    Width: size[0],
                    Height: size[1],
                    MipLevels: 1,
                    ArraySize: 1,
                    Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                    SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
                    Usage: D3D11_USAGE_DEFAULT,
                    BindFlags: D3D11_BIND_RENDER_TARGET.0 as u32,
                    ..Default::default()
                };
                let mut texture = None;
                self.device.CreateTexture2D(&desc, None, Some(&mut texture))?;
                return Ok(Surface { visual: None, chain: None, texture, size, shown: true });
            };
            let dxgi: IDXGIDevice = self.device.cast()?;
            let factory: IDXGIFactory2 = dxgi.GetAdapter()?.GetParent()?;
            let desc = DXGI_SWAP_CHAIN_DESC1 {
                Width: size[0],
                Height: size[1],
                Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
                BufferUsage: DXGI_USAGE_RENDER_TARGET_OUTPUT,
                BufferCount: 2,
                Scaling: DXGI_SCALING_STRETCH,
                SwapEffect: DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL,
                AlphaMode: DXGI_ALPHA_MODE_PREMULTIPLIED,
                ..Default::default()
            };
            let chain = factory.CreateSwapChainForComposition(&self.device, &desc, None)?;
            let visual = comp.CreateVisual()?;
            visual.SetContent(&chain)?;
            // Added when first shown; `true` with no reference = over the others.
            let _ = root;
            Ok(Surface { visual: Some(visual), chain: Some(chain), texture: None, size, shown: false })
        }
    }

    pub fn resize(&self, s: &mut Surface, size: [u32; 2]) -> Result<()> {
        if s.size != size {
            if let Some(chain) = &s.chain {
                unsafe {
                    self.ctx.OMSetRenderTargets(None, None);
                    chain.ResizeBuffers(0, size[0], size[1], Default::default(), DXGI_SWAP_CHAIN_FLAG(0))?;
                }
            }
            s.size = size;
        }
        Ok(())
    }

    /// Put a surface on the desktop at `at` (in the window), or take it off.
    pub fn place(&self, s: &mut Surface, at: Option<(f32, f32)>, below: Option<&Surface>) -> Result<()> {
        let (Some((_, _, root)), Some(visual)) = (&self.comp, &s.visual) else { return Ok(()) };
        unsafe {
            if let Some((x, y)) = at {
                visual.SetOffsetX2(x)?;
                visual.SetOffsetY2(y)?;
                if !s.shown {
                    // `below` stays under this one; without it, this one goes under everything.
                    match below.filter(|b| b.shown).and_then(|b| b.visual.as_ref()) {
                        Some(b) => root.AddVisual(visual, true, b)?,
                        None => root.AddVisual(visual, below.is_none(), None::<&IDCompositionVisual>)?,
                    }
                    s.shown = true;
                }
            } else if s.shown {
                root.RemoveVisual(visual)?;
                s.shown = false;
            }
        }
        Ok(())
    }

    pub fn commit(&self) -> Result<()> {
        match &self.comp {
            Some((dev, _, _)) => unsafe { dev.Commit() },
            None => Ok(()),
        }
    }

    fn write<T>(&self, buffer: &ID3D11Buffer, data: &[T]) -> Result<()> {
        let bytes = bytes_of(data);
        unsafe {
            let mut map = D3D11_MAPPED_SUBRESOURCE::default();
            self.ctx.Map(buffer, 0, D3D11_MAP_WRITE_DISCARD, 0, Some(&mut map))?;
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), map.pData as *mut u8, bytes.len());
            self.ctx.Unmap(buffer, 0);
        }
        Ok(())
    }

    fn begin(&self, s: &Surface) -> Result<()> {
        unsafe {
            let texture: ID3D11Texture2D = match &s.chain {
                Some(chain) => chain.GetBuffer(0)?,
                None => s.texture.clone().unwrap(),
            };
            let mut view = None;
            self.device.CreateRenderTargetView(&texture, None, Some(&mut view))?;
            let view = view.unwrap();
            self.ctx.ClearRenderTargetView(&view, &[0.0; 4]);
            self.ctx.OMSetRenderTargets(Some(&[Some(view)]), None);
            self.ctx.RSSetState(&self.raster);
            self.ctx.RSSetViewports(Some(&[D3D11_VIEWPORT {
                Width: s.size[0] as f32,
                Height: s.size[1] as f32,
                MaxDepth: 1.0,
                ..Default::default()
            }]));
            let params = [Some(self.params.clone())];
            self.ctx.VSSetConstantBuffers(0, Some(&params));
            self.ctx.PSSetConstantBuffers(0, Some(&params));
        }
        Ok(())
    }

    fn end(&self, s: &Surface) -> Result<()> {
        unsafe {
            self.ctx.OMSetRenderTargets(None, None);
            if let Some(chain) = &s.chain {
                chain.Present(0, DXGI_PRESENT(0)).ok()?;
            }
        }
        Ok(())
    }

    /// `scale`: physical pixels per pixel of the model (monitor × chosen size).
    pub fn draw_bunny(&self, s: &Surface, pose: &Pose, coat: usize, scale: f32) -> Result<()> {
        let [fur, patch, scarf] = COATS[coat].map(rgb);
        let e = |v: [f32; 3]| [v[0], v[1], v[2], 0.0];
        let params: [[f32; 4]; 9] = [
            [pose.yaw, pose.roll, pose.blink, pose.sleep],
            [pose.happy, pose.step, pose.head_yaw, pose.head_pitch],
            [pose.squash[0], pose.squash[1], pose.lift, 38.4 * scale],
            e(pose.ear_l),
            e(pose.ear_r),
            fur,
            patch,
            scarf,
            [BUNNY_FEET[0] * scale, BUNNY_FEET[1] * scale, scale, 0.055],
        ];
        self.begin(s)?;
        self.write(&self.params, &params)?;
        unsafe {
            self.ctx.IASetInputLayout(None);
            self.ctx.IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
            self.ctx.VSSetShader(&self.bunny.0, None);
            self.ctx.PSSetShader(&self.bunny.1, None);
            self.ctx.OMSetBlendState(&self.over, None, u32::MAX);
            self.ctx.Draw(3, 0);
        }
        self.end(s)
    }

    /// The first `ribbon` shapes are the ribbon's.
    pub fn draw_fx(&self, s: &Surface, shapes: &[Shape], ribbon: usize, k: f32) -> Result<()> {
        let shapes = &shapes[..shapes.len().min(MAX_SHAPES)];
        let ribbon = ribbon.min(shapes.len());
        self.begin(s)?;
        if !shapes.is_empty() {
            self.write(&self.params, &[s.size[0] as f32, k, 0.0, 0.0])?;
            self.write(&self.shapes, shapes)?;
        }
        unsafe {
            self.ctx.IASetInputLayout(&self.fx.2);
            self.ctx.IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLESTRIP);
            let (buffer, stride, offset) = (Some(self.shapes.clone()), size_of::<Shape>() as u32, 0u32);
            self.ctx.IASetVertexBuffers(0, 1, Some(&buffer), Some(&stride), Some(&offset));
            self.ctx.VSSetShader(&self.fx.0, None);
            self.ctx.PSSetShader(&self.fx.1, None);
            self.ctx.PSSetSamplers(0, Some(&[Some(self.sampler.clone())]));
            self.ctx.PSSetShaderResources(0, Some(&[self.pointer.clone()]));
            if ribbon > 0 {
                self.ctx.OMSetBlendState(&self.strongest, None, u32::MAX);
                self.ctx.DrawInstanced(4, ribbon as u32, 0, 0);
            }
            if shapes.len() > ribbon {
                self.ctx.OMSetBlendState(&self.over, None, u32::MAX);
                self.ctx.DrawInstanced(4, (shapes.len() - ribbon) as u32, 0, ribbon as u32);
            }
        }
        self.end(s)
    }

    /// The pointer's picture, for the elastic one (premultiplied BGRA).
    pub fn set_pointer(&mut self, size: [u32; 2], bgra: &[u8]) -> Result<()> {
        let desc = D3D11_TEXTURE2D_DESC {
            Width: size[0],
            Height: size[1],
            MipLevels: 1,
            ArraySize: 1,
            Format: DXGI_FORMAT_B8G8R8A8_UNORM,
            SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
            Usage: D3D11_USAGE_IMMUTABLE,
            BindFlags: D3D11_BIND_SHADER_RESOURCE.0 as u32,
            ..Default::default()
        };
        let data = D3D11_SUBRESOURCE_DATA { pSysMem: bgra.as_ptr() as *const c_void, SysMemPitch: size[0] * 4, SysMemSlicePitch: 0 };
        unsafe {
            let (mut texture, mut view) = (None, None);
            self.device.CreateTexture2D(&desc, Some(&data), Some(&mut texture))?;
            self.device.CreateShaderResourceView(&texture.unwrap(), None, Some(&mut view))?;
            self.pointer = view;
        }
        Ok(())
    }

    /// What a test surface holds, as BGRA rows.
    pub fn read(&self, s: &Surface) -> Result<Vec<u8>> {
        unsafe {
            let source = s.texture.as_ref().unwrap();
            let mut desc = D3D11_TEXTURE2D_DESC::default();
            source.GetDesc(&mut desc);
            desc.Usage = D3D11_USAGE_STAGING;
            desc.BindFlags = 0;
            desc.CPUAccessFlags = D3D11_CPU_ACCESS_READ.0 as u32;
            let mut copy = None;
            self.device.CreateTexture2D(&desc, None, Some(&mut copy))?;
            let copy = copy.unwrap();
            self.ctx.CopyResource(&copy, source);
            let mut map = D3D11_MAPPED_SUBRESOURCE::default();
            self.ctx.Map(&copy, 0, D3D11_MAP_READ, 0, Some(&mut map))?;
            let mut out = Vec::new();
            for y in 0..desc.Height as usize {
                let row = (map.pData as *const u8).add(y * map.RowPitch as usize);
                out.extend_from_slice(std::slice::from_raw_parts(row, desc.Width as usize * 4));
            }
            self.ctx.Unmap(&copy, 0);
            Ok(out)
        }
    }
}

/// A hue (0..1) as a bright colour.
fn hue(h: f32) -> [f32; 3] {
    [0.0, 4.0, 2.0].map(|n: f32| {
        let v = ((h * 6.0 + n).rem_euclid(6.0) - 3.0).abs() - 1.0;
        0.16 + 0.84 * v.clamp(0.0, 1.0)
    })
}

/// The frame's shapes, around `(ox, oy)` (the surface's corner on the screen),
/// and how many of them are the ribbon's. `pointer`: its hot spot and size.
pub fn shapes(sim: &Sim, now: f32, k: f32, origin: (f32, f32), at: (f32, f32), pointer: Option<[f32; 4]>) -> (Vec<Shape>, usize) {
    let mut out = Vec::new();
    let n = sim.ribbon.len();
    for i in 1..n {
        let (a, b) = (sim.ribbon[i - 1], sim.ribbon[i]);
        let mid = ((a.0 + b.0) / 2.0, (a.1 + b.1) / 2.0);
        let (f0, f1) = ((i - 1) as f32 / (n - 1) as f32, i as f32 / (n - 1) as f32);
        let (w0, w1) = ((0.5 + f0 * 3.5) * k, (0.5 + f1 * 3.5) * k);
        let c = hue(now * 0.19 + f1 * 0.55);
        out.push(Shape {
            rect: [
                mid.0 - origin.0,
                mid.1 - origin.1,
                (a.0 - b.0).abs() / 2.0 + w1 + 1.0,
                (a.1 - b.1).abs() / 2.0 + w1 + 1.0,
            ],
            p: [a.0 - mid.0, a.1 - mid.1, b.0 - mid.0, b.1 - mid.1],
            q: [w0, w1, 0.0, 0.0],
            col: [c[0], c[1], c[2], 0.15 + f1 * 0.75],
            kind: [5.0, 0.0, 0.0, 0.0],
        });
    }
    let ribbon = out.len();
    for p in &sim.particles {
        let left = p.left();
        let (x, y) = (p.x - origin.0, p.y - origin.1);
        let (half, params, col, kind) = match p.kind {
            Kind::Ring => {
                let r = (1.0 - left) * p.reach + 3.0 * k;
                (r + 6.0 * k, [r, (1.5 * left + 0.4) * k, k, 0.0], [0.14, 0.41, 1.0, left], 1.0)
            }
            Kind::Star => {
                let r = p.reach * left + k;
                (r + 2.0 * k, [r, 0.0, 0.0, 0.0], [1.0, 0.95, 0.66, 1.0], 2.0)
            }
            Kind::Heart => (p.reach * 2.0, [p.reach * 1.6, 0.0, 0.0, 0.0], [0.94, 0.34, 0.42, (left * 2.0).min(1.0)], 3.0),
            Kind::Zed => {
                let r = (3.0 + (1.0 - left) * 2.6) * k;
                (r * 2.0, [r, 0.0, 0.0, 0.0], [0.29, 0.23, 0.34, (std::f32::consts::PI * left).sin()], 4.0)
            }
        };
        out.push(Shape { rect: [x, y, half, half], p: params, q: [0.0; 4], col, kind: [kind, 0.0, 0.0, 0.0] });
    }
    // The pointer over everything, as Windows has it.
    if let (true, Some([hx, hy, w, h])) = (sim.stretch.amount > 0.0, pointer) {
        let m = sim.stretch.matrix([w / 2.0 - hx, h / 2.0 - hy]);
        let det = m[0] * m[3] - m[1] * m[2];
        let corners = [(-hx, -hy), (w - hx, -hy), (-hx, h - hy), (w - hx, h - hy)];
        let reach = |a: f32, b: f32| corners.iter().map(|(x, y)| (a * x + b * y).abs()).fold(0.0, f32::max) + 2.0;
        out.push(Shape {
            rect: [at.0 - origin.0, at.1 - origin.1, reach(m[0], m[1]), reach(m[2], m[3])],
            // The way back: from the screen to the picture.
            p: [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det],
            q: [hx, hy, w, h],
            col: [1.0; 4],
            kind: [6.0, 0.0, 0.0, 0.0],
        });
    }
    (out, ribbon)
}

/// Whether the screen shows Windows' pointer, as someone recording it would
/// see (the tests). `None` when this computer cannot tell.
pub fn pointer_seen() -> Option<bool> {
    unsafe {
        let gpu = Gpu::with(None, D3D_DRIVER_TYPE_HARDWARE).ok()?;
        let dxgi: IDXGIDevice = gpu.device.cast().ok()?;
        let output: IDXGIOutput1 = dxgi.GetAdapter().ok()?.EnumOutputs(0).ok()?.cast().ok()?;
        let copy = output.DuplicateOutput(&gpu.device).ok()?;
        let mut seen = None;
        for n in 0..12 {
            // A nudge, for there to be something to tell.
            let _ = windows::Win32::UI::WindowsAndMessaging::SetCursorPos(300 + n, 300);
            let (mut info, mut frame) = (DXGI_OUTDUPL_FRAME_INFO::default(), None);
            if copy.AcquireNextFrame(100, &mut info, &mut frame).is_ok() {
                if info.LastMouseUpdateTime != 0 {
                    seen = Some(info.PointerPosition.Visible.as_bool());
                }
                let _ = copy.ReleaseFrame();
            }
        }
        seen
    }
}
