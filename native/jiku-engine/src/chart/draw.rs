use super::{Chart, Kind};
use crate::svg::{escape_xml, estimate_text_px};
use std::f64::consts::{FRAC_PI_2, TAU};
use std::fmt::Write;

pub(super) const COLORS: [&str; 8] = [
    "#2563eb", "#0d9488", "#e87917", "#805ad5", "#dc4067", "#0891b2", "#637624", "#994d35",
];
const DARK: [&str; 8] = [
    "#78acff", "#3ed6be", "#ffa75c", "#b59aff", "#ff7399", "#56d3f4", "#b7d460", "#ed9a7a",
];

fn amount(n: f64) -> String {
    if n == 0. {
        return "0".into();
    }
    let s = n.abs().to_string();
    let (whole, decimal) = s.split_at(s.find('.').unwrap_or(s.len()));
    let mut result = if n < 0. {
        "-".to_string()
    } else {
        String::new()
    };
    for (i, c) in whole.chars().enumerate() {
        if i > 0 && (whole.len() - i) % 3 == 0 {
            result.push(',')
        }
        result.push(c);
    }
    result + decimal
}

fn label(s: &str, limit: usize) -> String {
    let mut width = 0;
    for (i, c) in s.char_indices() {
        width += if c.is_ascii() { 8 } else { 14 };
        if width > limit {
            return format!("{}…<title>{}</title>", escape_xml(&s[..i]), escape_xml(s));
        }
    }
    escape_xml(s)
}

struct Canvas {
    xml: String,
    ink: &'static str,
    grid: &'static str,
    bg: &'static str,
    colors: [&'static str; 8],
}

impl Canvas {
    fn color(&self, index: usize) -> String {
        match self.colors.get(index) {
            Some(c) => c.to_string(),
            None => format!("hsl({}, 63%, 50%)", (index * 137) % 360),
        }
    }

    fn legend(&mut self, x: usize, y: usize, i: usize, name: &str, space: usize) {
        let color = self.color(i);
        let text = label(name, space);
        write!(self.xml, r#"<rect x="{x}" y="{}" width="12" height="12" rx="3" fill="{color}"/><text x="{}" y="{y}">{text}</text>"#, y-11, x+21).unwrap();
    }

    fn pie(&mut self, chart: &Chart, height: usize) {
        let total: f64 = chart.rows.iter().map(|(_, v)| v[0]).sum();
        let cy = height / 2 + 28;
        let x = 202;
        let radius = 117;
        let mut angle = -FRAC_PI_2;
        let point = |a: f64| {
            (
                x as f64 + radius as f64 * a.cos(),
                cy as f64 + radius as f64 * a.sin(),
            )
        };
        let legend_y = cy + 5 - (chart.rows.len() - 1) * 17;
        let bg = self.bg;
        for (i, (name, values)) in chart.rows.iter().enumerate() {
            let color = self.color(i);
            let fraction = values[0] / total;
            // An almost full arc can round both endpoints to the same SVG
            // coordinate. Draw two arcs so the large sector never disappears.
            if fraction == 1. {
                write!(
                    self.xml,
                    r#"<circle cx="{x}" cy="{cy}" r="{radius}" fill="{color}"/>"#
                )
                .unwrap();
            } else if fraction > 0. {
                let (sx, sy) = point(angle);
                angle += fraction * TAU;
                let (ex, ey) = point(angle);
                let arc = format!("A{radius} {radius} 0 0 1");
                write!(self.xml, r#"<path d="M{x} {cy} L{sx:.4} {sy:.4} "#).unwrap();
                if fraction > 0.5 {
                    let (mx, my) = point(angle - fraction * TAU / 2.);
                    write!(self.xml, "{arc} {mx:.4} {my:.4} ").unwrap();
                }
                write!(
                    self.xml,
                    r#"{arc} {ex:.4} {ey:.4} Z" fill="{color}" stroke="{bg}" stroke-width="2"/>"#
                )
                .unwrap();
            }
            let y = legend_y + 34 * i;
            self.legend(365, y, i, name, 144);
            let value = amount(values[0]);
            write!(self.xml, r#"<text x="649" y="{y}" text-anchor="end">{}</text><text x="736" y="{y}" text-anchor="end" font-weight="600">{:.1}%</text>"#, label(&value, 102), fraction * 100.).unwrap();
        }
    }

    fn cartesian(&mut self, chart: &Chart, width: usize, top: usize) {
        let cols = chart.series.len();
        let pitch = ((width - 48) / cols).clamp(175, 320);
        let per_line = (width - 48) / pitch;
        for (i, name) in chart.series.iter().enumerate() {
            self.legend(
                24 + pitch * (i % per_line),
                84 + 24 * (i / per_line),
                i,
                name,
                pitch - 44,
            );
        }
        let mut low = 0f64;
        let mut high = 0f64;
        for &v in chart.rows.iter().flat_map(|(_, values)| values) {
            low = low.min(v);
            high = high.max(v);
        }
        if low == high {
            high = 1.
        }
        // 1, 2, 5 × 10^n ticks, with zero always on the scale.
        let raw = (high - low) / 4.;
        let magnitude = 10f64.powf(raw.log10().floor());
        let step = [1., 2., 5., 10.]
            .iter()
            .find(|&&n| n * magnitude >= raw)
            .unwrap_or(&10.)
            * magnitude;
        let min = (low / step).floor() as i32;
        let max = (high / step).ceil() as i32;
        let y = |v: f64| top as f64 + 200. * (max as f64 - v / step) / (max - min) as f64;
        let zero = y(0.);
        let ink = self.ink;
        let ticks = (min..=max)
            .map(|i| {
                let v = i as f64 * step;
                let text = if v != 0. && !(0.001..1e9).contains(&v.abs()) {
                    format!("{v:.1e}")
                } else {
                    amount((v * 10000.).round() / 10000.)
                };
                (v, text)
            })
            .collect::<Vec<_>>();
        let left = 40
            + ticks
                .iter()
                .map(|(_, t)| estimate_text_px(t, 8.))
                .max()
                .unwrap_or_default();
        let right = width - 24;
        for (v, text) in ticks {
            let line = if v == 0. { ink } else { self.grid };
            write!(self.xml, r#"<path d="M{left} {:.2} H{right}" stroke="{line}"/><text x="{}" y="{:.2}" text-anchor="end" font-size="12">{text}</text>"#, y(v), left-12, y(v)+4.).unwrap();
        }
        let band = (right - left) as f64 / chart.rows.len() as f64;
        let x = |i: usize| left as f64 + band * (i as f64 + 0.5);
        let bar = (band * 0.76 / cols as f64).min(64.);
        for (i, (name, _)) in chart.rows.iter().enumerate() {
            write!(
                self.xml,
                r#"<text x="{:.2}" y="{}" text-anchor="middle">{}</text>"#,
                x(i),
                top + 238,
                label(name, band as usize - 22)
            )
            .unwrap();
        }
        for j in 0..cols {
            let color = self.colors[j];
            if chart.kind == Kind::Line {
                let mut points = String::new();
                for (i, (_, row)) in chart.rows.iter().enumerate() {
                    write!(points, "{:.2},{:.2} ", x(i), y(row[j])).unwrap();
                }
                write!(self.xml, r#"<polyline points="{points}" fill="none" stroke="{color}" stroke-width="3" stroke-linejoin="round"/>"#).unwrap();
            }
            for (i, (name, row)) in chart.rows.iter().enumerate() {
                let value = amount(row[j]);
                let py = y(row[j]);
                let mut px = x(i);
                let tip = format!(
                    "{} · {} · {value}",
                    escape_xml(name),
                    escape_xml(chart.series[j])
                );
                if chart.kind == Kind::Bar {
                    px += (j as f64 - (cols - 1) as f64 / 2.) * bar;
                    write!(self.xml, r#"<rect x="{:.2}" y="{:.2}" width="{:.2}" height="{:.2}" fill="{color}"><title>{tip}</title></rect>"#,px-bar*0.46,py.min(zero),bar*0.92,(py-zero).abs()).unwrap();
                } else {
                    write!(self.xml, r#"<circle cx="{px:.2}" cy="{py:.2}" r="5" fill="{color}" stroke="{}" stroke-width="2"><title>{tip}</title></circle>"#,self.bg).unwrap();
                }
                let room = if cols == 1 { band } else { bar };
                if (chart.kind == Kind::Bar || cols == 1)
                    && (estimate_text_px(&value, 7.) + 5) as f64 <= room
                {
                    let ty = py + if row[j] < 0. { 16. } else { -10. };
                    write!(self.xml, r#"<text x="{px:.2}" y="{ty:.2}" text-anchor="middle" font-size="12" font-weight="600">{value}</text>"#).unwrap();
                }
            }
        }
    }
}

pub(super) fn svg(chart: &Chart, dark: bool) -> String {
    let (bg, ink, grid, colors) = if dark {
        ("#0d1117", "#e6edf3", "#303b49", DARK)
    } else {
        ("#ffffff", "#1e293b", "#dce5f0", COLORS)
    };
    let pie = chart.kind == Kind::Pie;
    let width = if pie {
        760
    } else {
        let group = if chart.kind == Kind::Line {
            128
        } else {
            (chart.series.len() * 64).clamp(128, 256)
        };
        (148 + chart.rows.len() * group).max(760)
    };
    let top = 90 + 24 * chart.series.len().div_ceil((width - 48) / 175);
    let height = if pie {
        (110 + chart.rows.len() * 34).max(346)
    } else {
        top + 262
    };
    let title = escape_xml(chart.title);
    let mut details = vec![chart.source, &chart.unit];
    if pie {
        details.push(chart.series[0]);
    }
    details.retain(|s| !s.is_empty());
    let subtitle = details.join(" · ");
    let mut description = String::new();
    for (name, values) in &chart.rows {
        write!(description, "{}: ", escape_xml(name)).unwrap();
        for (i, (key, v)) in chart.series.iter().zip(values).enumerate() {
            if i > 0 {
                description.push_str(", ");
            }
            write!(description, "{} {}", escape_xml(key), amount(*v)).unwrap();
        }
        description.push_str(". ");
    }
    let mut canvas = Canvas {
        bg,
        ink,
        grid,
        colors,
        xml: format!(
            r#"<svg data-chart="" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}" role="img" aria-label="{title}" font-family="system-ui,sans-serif" font-size="13" fill="{ink}"><title>{title}</title><desc>{description}</desc><rect width="100%" height="100%" fill="{bg}" rx="8"/><text x="24" y="30" font-size="17" font-weight="700">{}</text><text x="24" y="53" font-size="12" opacity=".8">{}</text>"#,
            label(chart.title, (width - 64) * 2 / 3),
            label(&subtitle, width - 64)
        ),
    };
    if pie {
        canvas.pie(chart, height);
    } else {
        canvas.cartesian(chart, width, top);
    }
    canvas.xml.push_str("</svg>");
    canvas.xml
}
