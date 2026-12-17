//! Nota do dia: janela que se arrasta, gruda nas bordas da área útil e se guarda numa aba lateral.
//! A janela tem tamanho fixo. O CSS desenha a nota ou a aba dentro dela, e uma região recorta o resto,
//! para o que está transparente não receber cliques.

use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::Graphics::Dwm::DwmFlush;
use windows::Win32::Graphics::Gdi::{
    CreateRectRgn, GetMonitorInfoW, MonitorFromPoint, SetWindowRgn, MONITORINFO, MONITOR_DEFAULTTONEAREST,
};
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{
    GetCursorPos, SetWindowPos, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOSIZE, SWP_NOZORDER, WM_NCACTIVATE, WM_NCPAINT,
};

pub const LABEL: &str = "nota";

// Medidas em pixels lógicos; as da nota acompanham `.nota` no styles.css.
const WIDTH: f64 = 324.0;
/// Espaço em volta da nota. Com a janela encostada na borda, é a distância que se vê.
const MARGIN: f64 = 12.0;
/// Altura da aba, que pode ser maior que a nota vazia.
const TAB: f64 = 128.0;
/// Distância em que a borda começa a puxar.
const PULL: f64 = 64.0;
/// Quanto do cabeçalho sempre sobra na tela.
const HEADER: f64 = 60.0;
/// Segundos de embalo que a nota ainda percorre depois de solta.
const GLIDE: f64 = 0.14;
const MAX_SPEED: f64 = 3000.0;

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
enum End {
    Start,
    End,
}

/// O que a tela precisa saber para desenhar.
#[derive(Serialize, Clone, PartialEq, Debug)]
pub struct View {
    side: End,
    tab: bool,
    drag: bool,
    /// Por cima das outras janelas.
    pinned: bool,
    /// Se soltar agora, vira aba.
    stow: bool,
    /// Bordas que estão puxando, na horizontal e na vertical.
    pull: [Option<End>; 2],
}

/// Como a pessoa deixou a nota. Fica num arquivo próprio, ao lado do `settings.json`.
#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
#[serde(default)]
struct Kept {
    on: bool,
    pinned: bool,
    tab: bool,
    side: End,
    dock: [Option<End>; 2],
    free: [f64; 2],
    /// Um ponto do monitor em que ela estava. Sem esse monitor, vale o mais perto.
    at: [f64; 2],
}

impl Default for Kept {
    fn default() -> Self {
        State::default().kept()
    }
}

#[derive(Clone, Copy)]
struct Span {
    low: f64,
    high: f64,
}

#[derive(Default)]
pub struct Nota(Mutex<State>);

struct State {
    pos: [f64; 2],
    vel: [f64; 2],
    /// Último ponto do cursor, que também escolhe o monitor.
    cursor: [f64; 2],
    /// Onde a nota foi pega, em pixels lógicos a partir do canto da janela.
    grab: Option<[f64; 2]>,
    trail: VecDeque<(Instant, [f64; 2])>,
    dock: [Option<End>; 2],
    free: [f64; 2],
    side: End,
    tab: bool,
    stow: bool,
    pull: [Option<End>; 2],
    card: f64,
    /// Parte da janela que aparece e recebe cliques (x, y, largura e altura).
    area: [f64; 4],
    /// Área e escala do recorte que já está na janela.
    cut: Option<([f64; 4], f64)>,
    calm: bool,
    on: bool,
    pinned: bool,
    placed: bool,
    running: bool,
    /// O que já está no arquivo.
    saved: Option<Kept>,
}

impl Default for State {
    fn default() -> Self {
        Self {
            pos: [0.0; 2],
            vel: [0.0; 2],
            cursor: [0.0; 2],
            grab: None,
            trail: VecDeque::new(),
            dock: [Some(End::End), Some(End::Start)],
            free: [0.0; 2],
            side: End::End,
            tab: false,
            stow: false,
            pull: [None; 2],
            card: 200.0,
            area: [0.0, 0.0, WIDTH, 200.0 + 2.0 * MARGIN],
            cut: None,
            calm: false,
            on: false,
            pinned: true,
            placed: false,
            running: false,
            saved: None,
        }
    }
}

/// Perto da borda o movimento encolhe e a nota cola; a `radius` de distância volta ao normal, sem salto.
fn magnet(at: f64, edge: f64, radius: f64) -> f64 {
    let d = at - edge;
    if d.abs() < radius {
        edge + d * (d.abs() / radius).powf(1.4)
    } else {
        at
    }
}

fn nearest(at: f64, span: Span) -> (End, f64) {
    if (at - span.low).abs() <= (at - span.high).abs() {
        (End::Start, span.low)
    } else {
        (End::End, span.high)
    }
}

/// Borda em que a nota encaixa se parar em `at`. Passar da borda também encaixa.
fn dock_at(at: f64, span: Span, radius: f64) -> Option<End> {
    let (end, edge) = nearest(at, span);
    let outside = at < span.low || at > span.high;
    (outside || (at - edge).abs() < radius).then_some(end)
}

impl State {
    fn kept(&self) -> Kept {
        let Self { on, pinned, tab, side, dock, free, cursor: at, .. } = *self;
        Kept { on, pinned, tab, side, dock, free, at }
    }

    fn restore(&mut self, kept: Kept) {
        let Kept { on, pinned, tab, side, dock, free, at } = kept;
        (self.on, self.pinned, self.tab, self.side) = (on, pinned, tab, side);
        (self.dock, self.free, self.cursor) = (dock, free, at);
    }

    /// Até onde o canto da janela pode ir em cada eixo.
    fn spans(&self, work: [Span; 2], scale: f64) -> [Span; 2] {
        let height = if self.tab { self.card.max(TAB) } else { self.card };
        let size = [WIDTH * scale, (height + 2.0 * MARGIN) * scale];
        [0, 1].map(|a| Span { low: work[a].low, high: (work[a].high - size[a]).max(work[a].low) })
    }

    fn resting(&self, spans: [Span; 2]) -> [f64; 2] {
        [0, 1].map(|a| {
            let dock = if a == 0 && self.tab { Some(self.side) } else { self.dock[a] };
            match dock {
                Some(End::Start) => spans[a].low,
                Some(End::End) => spans[a].high,
                None => self.free[a].clamp(spans[a].low, spans[a].high),
            }
        })
    }

    fn dragging(&mut self, grab: [f64; 2], work: [Span; 2], spans: [Span; 2], scale: f64, now: Instant) -> [f64; 2] {
        let raw = [0, 1].map(|a| self.cursor[a] - grab[a] * scale);
        self.trail.push_back((now, raw));
        if self.trail.len() > 6 {
            self.trail.pop_front();
        }
        // O cursor não passa da tela: encostá-lo na lateral vale o mesmo que empurrar a nota para fora.
        let out = 0.3 * WIDTH * scale;
        let left = raw[0] < spans[0].low - out || self.cursor[0] <= work[0].low + 1.0;
        let right = raw[0] > spans[0].high + out || self.cursor[0] >= work[0].high - 2.0;
        self.stow = left || right;
        if self.stow {
            self.side = if left { End::Start } else { End::End };
        }
        let radius = PULL * scale;
        self.pull = [0, 1].map(|a| {
            let (end, edge) = nearest(raw[a], spans[a]);
            ((raw[a] - edge).abs() < radius).then_some(end)
        });
        let to = [0, 1].map(|a| magnet(raw[a], nearest(raw[a], spans[a]).1, radius));
        [to[0], to[1].clamp(work[1].low, work[1].high - HEADER * scale)]
    }

    fn release(&mut self, work: [Span; 2], scale: f64) {
        if self.grab.take().is_none() {
            return;
        }
        let spans = self.spans(work, scale);
        let land = match (self.trail.front(), self.trail.back()) {
            (Some((t0, from)), Some((t1, to))) => {
                let secs = t1.duration_since(*t0).as_secs_f64().max(0.016);
                let max = MAX_SPEED * scale;
                [0, 1].map(|a| to[a] + ((to[a] - from[a]) / secs).clamp(-max, max) * GLIDE)
            }
            _ => self.pos,
        };
        self.trail.clear();
        self.dock = [0, 1].map(|a| dock_at(land[a], spans[a], PULL * scale));
        self.free = land;
        self.tab = std::mem::take(&mut self.stow);
        if self.tab {
            self.dock[0] = Some(self.side);
        } else {
            self.side = nearest(land[0], spans[0]).0;
        }
        self.pull = [None; 2];
    }

    /// Leva à borda pelo teclado. Na lateral em que já está, guarda na aba.
    fn press(&mut self, axis: usize, end: End) {
        if axis == 0 {
            self.tab = !self.tab && self.dock[0] == Some(end);
            self.side = end;
        }
        self.dock[axis] = Some(end);
    }

    /// Avança a mola. Devolve `true` quando a nota parou.
    fn step(&mut self, to: [f64; 2], secs: f64) -> bool {
        const SLICES: usize = 8;
        // Solta, ela passa da borda só o que cabe na margem: a nota não invade o monitor ao lado.
        let (k, c) = if self.grab.is_some() { (2600.0, 98.0) } else { (300.0, 29.0) };
        if self.calm {
            (self.pos, self.vel) = (to, [0.0; 2]);
        }
        let dt = secs.min(0.032) / SLICES as f64;
        for a in 0..2 {
            for _ in 0..SLICES {
                self.vel[a] += ((to[a] - self.pos[a]) * k - self.vel[a] * c) * dt;
                self.pos[a] += self.vel[a] * dt;
            }
            if (to[a] - self.pos[a]).abs() < 0.3 && self.vel[a].abs() < 6.0 {
                (self.pos[a], self.vel[a]) = (to[a], 0.0);
            }
        }
        self.pos == to
    }

    fn view(&self) -> View {
        View {
            side: self.side,
            tab: self.tab,
            drag: self.grab.is_some(),
            pinned: self.pinned,
            stow: self.stow,
            pull: self.pull,
        }
    }
}

fn cursor() -> Option<[f64; 2]> {
    let mut p = POINT::default();
    unsafe { GetCursorPos(&mut p) }.ok()?;
    Some([p.x.into(), p.y.into()])
}

/// Área útil (sem a barra de tarefas) do monitor mais perto do ponto.
fn work_area(at: [f64; 2]) -> [Span; 2] {
    let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
    let r = unsafe {
        let monitor = MonitorFromPoint(POINT { x: at[0] as i32, y: at[1] as i32 }, MONITOR_DEFAULTTONEAREST);
        let _ = GetMonitorInfoW(monitor, &mut info);
        info.rcWork
    };
    [Span { low: r.left.into(), high: r.right.into() }, Span { low: r.top.into(), high: r.bottom.into() }]
}

fn scale_of(hwnd: HWND) -> f64 {
    f64::from(unsafe { GetDpiForWindow(hwnd) }.max(96)) / 96.0
}

// shortcut: se a resolução mudar com a nota parada, ela só se ajeita no próximo uso ou ao religar; se incomodar, tratar WM_DISPLAYCHANGE em `no_frame`.
/// Muda o estado e põe a nota em movimento. Um só laço por vez.
fn change(app: &AppHandle, f: impl FnOnce(&mut State, f64)) {
    let Some(hwnd) = app.get_webview_window(LABEL).and_then(|w| w.hwnd().ok()) else { return };
    let raw = hwnd.0 as isize;
    let start = {
        let nota = app.state::<Nota>();
        let mut state = nota.0.lock().unwrap();
        f(&mut state, scale_of(HWND(raw as _)));
        !std::mem::replace(&mut state.running, true)
    };
    if start {
        let app = app.clone();
        std::thread::spawn(move || run(&app, raw));
    }
}

/// Move a janela a cada quadro do monitor, até parar.
/// As chamadas à janela ficam fora da trava: algumas esperam a thread principal, que também a usa.
fn run(app: &AppHandle, raw: isize) {
    let hwnd = HWND(raw as _);
    let mut last = Instant::now();
    let mut shown: Option<View> = None;
    let mut still_for = 0;
    loop {
        if unsafe { DwmFlush() }.is_err() {
            std::thread::sleep(Duration::from_millis(8));
        }
        let (now, scale, pointer) = (Instant::now(), scale_of(hwnd), cursor());
        let (pos, view, cut, stopped) = {
            let nota = app.state::<Nota>();
            let mut state = nota.0.lock().unwrap();
            if let (Some(_), Some(p)) = (state.grab, pointer) {
                state.cursor = p;
            }
            let work = work_area(state.cursor);
            let spans = state.spans(work, scale);
            let to = match state.grab {
                Some(grab) => state.dragging(grab, work, spans, scale, now),
                None => state.resting(spans),
            };
            let still = state.step(to, now.duration_since(last).as_secs_f64()) && state.grab.is_none();
            still_for = if still { still_for + 1 } else { 0 };
            // Ao chegar em outro monitor, a escala nova leva alguns quadros para valer.
            let stopped = still_for > 3;
            state.running = !stopped;
            let wanted = Some((state.area, scale));
            let cut = if state.cut == wanted { None } else { wanted };
            state.cut = wanted;
            (state.pos, state.view(), cut, stopped)
        };
        last = now;
        unsafe {
            let flags = SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS;
            let _ = SetWindowPos(hwnd, None, pos[0].round() as i32, pos[1].round() as i32, 0, 0, flags);
            if let Some((area, scale)) = cut {
                let [x, y, w, h] = area.map(|v| v * scale);
                // Depois desta chamada a região é do Windows, que a apaga.
                let region = CreateRectRgn(x.floor() as i32, y.floor() as i32, (x + w).ceil() as i32, (y + h).ceil() as i32);
                SetWindowRgn(hwnd, Some(region), true);
            }
        }
        if shown.as_ref() != Some(&view) {
            let _ = app.emit_to(LABEL, "nota", &view);
            shown = Some(view);
        }
        if stopped {
            return save(app);
        }
    }
}

fn path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("nota.json"))
}

/// Guarda como a nota está, se mudou.
fn save(app: &AppHandle) {
    let nota = app.state::<Nota>();
    let mut state = nota.0.lock().unwrap();
    let kept = state.kept();
    // Antes da primeira vez na tela, o lugar ainda não é escolha da pessoa.
    if !state.placed || state.saved.as_ref() == Some(&kept) {
        return;
    }
    let write = |path: PathBuf| {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        std::fs::write(path, serde_json::to_string_pretty(&kept)?)
    };
    match path(app).map(write) {
        Some(Err(e)) => eprintln!("nota do dia: {e}"),
        _ => state.saved = Some(kept),
    }
}

/// Ao iniciar, volta como a pessoa deixou.
pub fn start(app: &AppHandle) {
    bare(app);
    let kept = path(app).and_then(|p| std::fs::read_to_string(p).ok()).and_then(|s| serde_json::from_str::<Kept>(&s).ok());
    let Some(kept) = kept else { return };
    let (on, pinned) = (kept.on, kept.pinned);
    {
        let nota = app.state::<Nota>();
        let mut state = nota.0.lock().unwrap();
        state.restore(kept.clone());
        state.saved = Some(kept);
    }
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.set_always_on_top(pinned);
    }
    if on {
        show(app, true);
    }
}

// Mensagens sem nome no Windows: pedem para desenhar a barra de título e a moldura com o tema.
const WM_NCUAHDRAWCAPTION: u32 = 0xAE;
const WM_NCUAHDRAWFRAME: u32 = 0xAF;

/// Não deixa o Windows desenhar moldura nenhuma.
unsafe extern "system" fn no_frame(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM, _id: usize, _data: usize) -> LRESULT {
    match msg {
        WM_NCPAINT | WM_NCUAHDRAWCAPTION | WM_NCUAHDRAWFRAME => LRESULT(0),
        // O foco muda normalmente; -1 pede para não redesenhar a moldura.
        WM_NCACTIVATE => unsafe { DefSubclassProc(hwnd, msg, w, LPARAM(-1)) },
        _ => unsafe { DefSubclassProc(hwnd, msg, w, l) },
    }
}

/// Janela com recorte perde a moldura moderna, e o Windows desenharia a barra de título antiga atrás da nota.
/// Chamar na thread principal, dona da janela.
fn bare(app: &AppHandle) {
    let Some(hwnd) = app.get_webview_window(LABEL).and_then(|w| w.hwnd().ok()) else { return };
    let _ = unsafe { SetWindowSubclass(hwnd, Some(no_frame), 1, 0) };
}

/// Mostra ou esconde, e avisa os Ajustes.
pub fn show(app: &AppHandle, on: bool) {
    let Some(win) = app.get_webview_window(LABEL) else { return };
    change(app, |state, scale| {
        state.on = on;
        if on && !state.placed {
            state.placed = true;
            // Sem um lugar guardado, aparece no monitor do mouse.
            if state.saved.is_none() {
                state.cursor = cursor().unwrap_or_default();
            }
            state.pos = state.resting(state.spans(work_area(state.cursor), scale));
            state.pos[0] += if state.side == End::End { 40.0 } else { -40.0 } * scale;
        }
    });
    let _ = if on { win.show() } else { win.hide() };
    let _ = app.emit("nota-shown", on);
}

/// Pelo menu da bandeja.
pub fn toggle(app: &AppHandle) {
    let on = app.state::<Nota>().0.lock().unwrap().on;
    show(app, !on);
}

#[tauri::command]
pub fn nota_shown(state: tauri::State<'_, Nota>) -> bool {
    state.0.lock().unwrap().on
}

#[tauri::command]
pub fn nota_show(app: AppHandle, on: bool) {
    show(&app, on);
}

#[tauri::command]
pub fn nota_pin(app: AppHandle, on: bool) -> Result<(), String> {
    let win = app.get_webview_window(LABEL).ok_or("a nota não existe")?;
    win.set_always_on_top(on).map_err(|e| e.to_string())?;
    change(&app, |state, _| state.pinned = on);
    Ok(())
}

#[tauri::command]
pub fn nota_ready(app: AppHandle, calm: bool) -> View {
    let nota = app.state::<Nota>();
    let mut state = nota.0.lock().unwrap();
    state.calm = calm;
    state.view()
}

/// Altura da nota aberta e a parte da janela em uso agora.
#[tauri::command]
pub fn nota_area(app: AppHandle, card: f64, area: [f64; 4]) {
    change(&app, |state, _| (state.card, state.area) = (card, area));
}

#[tauri::command]
pub fn nota_drag(app: AppHandle) {
    let Some(at) = cursor() else { return };
    change(&app, |state, scale| {
        let grab = [0, 1].map(|a| (at[a] - state.pos[a]) / scale);
        // Vindo da aba, segura pelo cabeçalho.
        state.grab = Some([grab[0].clamp(MARGIN + 8.0, WIDTH - 60.0), grab[1].clamp(MARGIN + 6.0, MARGIN + 40.0)]);
        state.cursor = at;
        state.tab = false;
        state.trail.clear();
    });
}

#[tauri::command]
pub fn nota_drop(app: AppHandle) {
    change(&app, |state, scale| state.release(work_area(state.cursor), scale));
}

#[tauri::command]
pub fn nota_tab(app: AppHandle, on: bool) {
    change(&app, |state, _| {
        state.tab = on;
        state.dock[0] = Some(state.side);
    });
}

#[tauri::command]
pub fn nota_arrow(app: AppHandle, key: String) {
    let (axis, end) = match key.as_str() {
        "ArrowLeft" => (0, End::Start),
        "ArrowRight" => (0, End::End),
        "ArrowUp" => (1, End::Start),
        "ArrowDown" => (1, End::End),
        _ => return,
    };
    change(&app, |state, _| state.press(axis, end));
}

#[cfg(test)]
mod tests {
    use super::*;

    const WORK: [Span; 2] = [Span { low: 0.0, high: 1920.0 }, Span { low: 0.0, high: 1032.0 }];

    /// Arrasta em linha reta até o canto da janela chegar a `to` e espera um pouco antes de soltar.
    fn drag(from: [f64; 2], to: [f64; 2]) -> State {
        let grab = [100.0, 30.0];
        let mut s = State { pos: from, grab: Some(grab), ..Default::default() };
        let start = Instant::now();
        for i in 1..=40 {
            let part = f64::from(i.min(32)) / 32.0;
            s.cursor = [0, 1].map(|a| from[a] + (to[a] - from[a]) * part + grab[a]);
            let spans = s.spans(WORK, 1.0);
            let at = s.dragging(grab, WORK, spans, 1.0, start + Duration::from_millis(i as u64 * 16));
            s.step(at, 0.016);
        }
        s
    }

    /// Solta depois de andar `dx` em 80 ms.
    fn throw(from: f64, dx: f64) -> State {
        let mut s = State { grab: Some([100.0, 30.0]), ..Default::default() };
        let start = Instant::now();
        s.trail = VecDeque::from([(start, [from, 400.0]), (start + Duration::from_millis(80), [from + dx, 400.0])]);
        s.release(WORK, 1.0);
        s
    }

    #[test]
    fn o_ima_puxa_perto_e_nao_da_salto_no_limite() {
        assert_eq!(magnet(100.0, 100.0, 64.0), 100.0);
        assert!(magnet(110.0, 100.0, 64.0) < 101.0);
        assert!(magnet(90.0, 100.0, 64.0) > 99.0);
        assert!((magnet(163.99, 100.0, 64.0) - 163.99).abs() < 0.1);
        assert_eq!(magnet(170.0, 100.0, 64.0), 170.0);
    }

    #[test]
    fn solta_perto_encaixa_no_canto_e_longe_fica_onde_parou() {
        let mut s = drag([800.0, 400.0], [30.0, 20.0]);
        assert_eq!(s.pull, [Some(End::Start), Some(End::Start)]);
        s.release(WORK, 1.0);
        assert!(!s.tab);
        assert_eq!(s.resting(s.spans(WORK, 1.0)), [0.0, 0.0]);

        let mut s = drag([800.0, 400.0], [700.0, 300.0]);
        s.release(WORK, 1.0);
        assert_eq!(s.dock, [None, None]);
        assert_eq!(s.resting(s.spans(WORK, 1.0)), [700.0, 300.0]);
    }

    #[test]
    fn solta_com_embalo_desliza_e_pode_chegar_na_borda() {
        let s = throw(900.0, 80.0);
        assert_eq!(s.dock, [None, None]);
        assert!((s.free[0] - 1120.0).abs() < 0.01);
        assert_eq!(throw(1000.0, 230.0).dock, [Some(End::End), None]);
    }

    #[test]
    fn empurrar_para_fora_guarda_na_aba() {
        let mut s = drag([800.0, 400.0], [1720.0, 400.0]);
        assert!(s.stow);
        s.release(WORK, 1.0);
        assert!(s.tab);
        assert_eq!(s.side, End::End);
        assert_eq!(s.resting(s.spans(WORK, 1.0)), [1596.0, 400.0]);
    }

    #[test]
    fn encostar_o_cursor_na_lateral_tambem_guarda() {
        let mut s = State { cursor: [1919.0, 400.0], ..Default::default() };
        let spans = s.spans(WORK, 1.0);
        s.dragging([224.0, 30.0], WORK, spans, 1.0, Instant::now());
        assert!(s.stow);
        assert_eq!(s.side, End::End);
    }

    #[test]
    fn embaixo_acompanha_a_altura_e_a_escala() {
        let mut s = State { dock: [Some(End::End); 2], ..Default::default() };
        assert_eq!(s.resting(s.spans(WORK, 1.0)), [1596.0, 808.0]);
        s.card = 300.0;
        assert_eq!(s.resting(s.spans(WORK, 1.5)), [1434.0, 546.0]);
        (s.card, s.tab) = (88.0, true);
        assert_eq!(s.resting(s.spans(WORK, 1.0)), [1596.0, 880.0]);
    }

    #[test]
    fn a_mola_passa_um_pouco_e_para_no_lugar() {
        let mut s = State::default();
        let mut most = 0.0_f64;
        let frames = (1..300).find(|_| {
            let done = s.step([1500.0, 0.0], 1.0 / 60.0);
            most = most.max(s.pos[0]);
            done
        });
        assert!(frames.is_some_and(|f| f < 70), "{frames:?}");
        assert!(most > 1502.0 && most < 1500.0 + 1.5 * MARGIN, "{most}");
    }

    #[test]
    fn volta_como_a_pessoa_deixou() {
        let mut s = drag([800.0, 400.0], [700.0, 300.0]);
        s.release(WORK, 1.0);
        (s.on, s.pinned) = (true, false);
        let json = serde_json::to_string(&s.kept()).unwrap();
        let mut back = State::default();
        back.restore(serde_json::from_str(&json).unwrap());
        assert_eq!(back.kept(), s.kept());
        assert_eq!(back.resting(back.spans(WORK, 1.0)), [700.0, 300.0]);
        // O monitor ficou menor: continua inteira na tela.
        let small = [Span { low: 0.0, high: 800.0 }, Span { low: 0.0, high: 400.0 }];
        assert_eq!(back.resting(back.spans(small, 1.0)), [476.0, 176.0]);
        // Um arquivo de outra versão completa com o padrão.
        assert!(serde_json::from_str::<Kept>("{\"on\":true}").unwrap().pinned);
    }

    #[test]
    fn a_seta_leva_a_borda_e_na_segunda_vez_guarda() {
        let mut s = State::default();
        s.press(0, End::Start);
        assert!(!s.tab);
        s.press(0, End::Start);
        assert!(s.tab);
        s.press(0, End::End);
        assert_eq!((s.tab, s.side), (false, End::End));
    }
}
