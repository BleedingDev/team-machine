//! shared QR rendering. used by `tm app connect` (client pairing)
//! and `tm machine network invite` (federation pairing), with one implementation.

use anyhow::{Context, Result};
use qrcode::{EcLevel, QrCode};

fn encode(text: &str) -> Result<QrCode> {
    QrCode::with_error_correction_level(text.as_bytes(), EcLevel::M).context("encode QR")
}

/// render `text` as a compact terminal QR code (half-blocks square 2:1 cells; `EcLevel::M` keeps scan margin).
pub fn render_qr(text: &str) -> Result<String> {
    let code = encode(text)?;
    let width = code.width();
    let modules = code.to_colors();
    let dark = |x: i32, y: i32| -> bool {
        if x < 0 || y < 0 || x >= width as i32 || y >= width as i32 {
            return false;
        }
        modules[y as usize * width + x as usize] == qrcode::Color::Dark
    };
    // qr readers expect a four-module quiet zone.
    let quiet = 4i32;
    let mut out = String::new();
    let lo = -quiet;
    let hi = width as i32 + quiet;
    let mut y = lo;
    while y < hi {
        for x in lo..hi {
            let top = dark(x, y);
            let bot = dark(x, y + 1);
            out.push(match (top, bot) {
                (true, true) => '█',
                (true, false) => '▀',
                (false, true) => '▄',
                (false, false) => ' ',
            });
        }
        out.push('\n');
        y += 2;
    }
    Ok(out)
}

pub(crate) fn render_qr_png(text: &str) -> Result<String> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    let image = encode(text)?
        .render::<image::Luma<u8>>()
        .module_dimensions(6, 6)
        .build();
    let mut bytes = std::io::Cursor::new(Vec::new());
    image.write_to(&mut bytes, image::ImageFormat::Png)?;
    Ok(STANDARD.encode(bytes.into_inner()))
}
