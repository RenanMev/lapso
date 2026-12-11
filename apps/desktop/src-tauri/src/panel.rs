//! Painel da bandeja: abre junto ao ícone e fecha ao perder o foco.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::tray::MouseButtonState;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Rect};

pub const LABEL: &str = "tray";
/// Distância do ícone e das bordas da tela.
const GAP: f64 = 8.0;
/// Clicar no ícone já tira o foco do painel; dentro deste tempo, o clique foi o que o fechou.
const SAME_CLICK: Duration = Duration::from_millis(300);

#[derive(Default)]
pub struct Panel(Mutex<State>);

#[derive(Default)]
struct State {
    hidden_at: Option<Instant>,
    was_open: bool,
}

#[derive(Clone, Copy)]
struct Area {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// Canto do painel: centrado no ícone, do lado da tela que tem espaço e dentro da área útil.
fn place(icon: Area, work: Area, (w, h): (f64, f64), gap: f64) -> (f64, f64) {
    let on_top_half = icon.y + icon.h / 2.0 < work.y + work.h / 2.0;
    let y = if on_top_half { icon.y + icon.h + gap } else { icon.y - h - gap };
    let x = icon.x + (icon.w - w) / 2.0;
    let fit = |v: f64, start: f64, len: f64, size: f64| v.min(start + len - size - gap).max(start + gap);
    (fit(x, work.x, work.w, w), fit(y, work.y, work.h, h))
}

/// Trata o clique no ícone. Devolve `false` se o painel não existe nesta plataforma.
pub fn click(app: &AppHandle, icon: &Rect, button: MouseButtonState) -> bool {
    let Some(win) = app.get_webview_window(LABEL) else { return false };
    let visible = win.is_visible().unwrap_or(false);
    let panel = app.state::<Panel>();
    if button == MouseButtonState::Down {
        let mut state = panel.0.lock().unwrap();
        state.was_open = visible || state.hidden_at.is_some_and(|t| t.elapsed() < SAME_CLICK);
        return true;
    }
    let was_open = std::mem::take(&mut panel.0.lock().unwrap().was_open);
    if was_open {
        let _ = win.hide();
    } else {
        show(app, icon);
    }
    true
}

pub fn hidden(app: &AppHandle) {
    app.state::<Panel>().0.lock().unwrap().hidden_at = Some(Instant::now());
}

fn show(app: &AppHandle, icon: &Rect) {
    let Some(win) = app.get_webview_window(LABEL) else { return };
    let Some(config) = app.config().app.windows.iter().find(|w| w.label == LABEL) else { return };
    let at = icon.position.to_physical::<f64>(1.0);
    let size = icon.size.to_physical::<f64>(1.0);
    let icon = Area { x: at.x, y: at.y, w: size.width, h: size.height };
    let monitor = app.monitor_from_point(icon.x + icon.w / 2.0, icon.y + icon.h / 2.0).ok().flatten();
    if let Some(monitor) = monitor {
        // A escala é a do monitor do ícone: a janela ainda pode estar com a de outro.
        let scale = monitor.scale_factor();
        let (w, h) = (config.width * scale, config.height * scale);
        let work = monitor.work_area();
        let work = Area {
            x: work.position.x.into(),
            y: work.position.y.into(),
            w: work.size.width.into(),
            h: work.size.height.into(),
        };
        let (x, y) = place(icon, work, (w, h), GAP * scale);
        let position = PhysicalPosition::new(x.round() as i32, y.round() as i32);
        // Mudar de monitor pode mudar a escala da janela e, com ela, o tamanho e o canto: acerta depois.
        let _ = win.set_position(position);
        let _ = win.set_size(PhysicalSize::new(w.round() as u32, h.round() as u32));
        let _ = win.set_position(position);
    }
    let _ = win.show();
    let _ = win.set_focus();
}

#[cfg(test)]
mod tests {
    use super::*;

    const PANEL: (f64, f64) = (360.0, 320.0);

    fn at(icon: (f64, f64), work: (f64, f64, f64, f64)) -> (f64, f64) {
        let (x, y, w, h) = work;
        place(Area { x: icon.0, y: icon.1, w: 24.0, h: 24.0 }, Area { x, y, w, h }, PANEL, GAP)
    }

    #[test]
    fn abre_acima_da_barra_de_baixo_e_abaixo_da_de_cima() {
        assert_eq!(at((1000.0, 1044.0), (0.0, 0.0, 1920.0, 1032.0)), (832.0, 704.0));
        assert_eq!(at((1000.0, 12.0), (0.0, 48.0, 1920.0, 1032.0)), (832.0, 56.0));
    }

    #[test]
    fn nao_passa_das_bordas() {
        assert_eq!(at((1890.0, 1044.0), (0.0, 0.0, 1920.0, 1032.0)).0, 1552.0);
        assert_eq!(at((12.0, 1000.0), (48.0, 0.0, 1872.0, 1080.0)), (56.0, 672.0));
    }

    #[test]
    fn fica_no_monitor_do_icone() {
        assert_eq!(at((-100.0, 1044.0), (-1920.0, 0.0, 1920.0, 1032.0)), (-368.0, 704.0));
        assert_eq!(at((2500.0, -30.0), (1920.0, -1080.0, 2560.0, 1032.0)), (2332.0, -376.0));
    }

    #[test]
    fn em_tela_menor_que_o_painel_mostra_o_comeco() {
        assert_eq!(at((10.0, 190.0), (0.0, 0.0, 300.0, 200.0)), (8.0, 8.0));
    }
}
