const { app, BrowserWindow, globalShortcut, ipcMain, screen, shell } = require('electron');
const path = require('path');
const { autoUpdater } = require('electron-updater');

const isMac = process.platform === 'darwin';
const RELEASES_URL = 'https://github.com/khh4513-del/mochi-ghost-finder/releases/latest';
let win;
let compact = false;
let fullBounds = null;
let fullOpacity = 0.96;
let compactOpacity = 0.85;
const COMPACT_W = 290;

function workArea() {
  return screen.getDisplayMatching(win ? win.getBounds() : screen.getPrimaryDisplay().bounds).workArea;
}

function createWindow() {
  const wa = screen.getPrimaryDisplay().workArea;
  win = new BrowserWindow({
    width: 420,
    height: Math.min(900, wa.height - 40),
    x: wa.x + wa.width - 440,
    y: wa.y + 20,
    minWidth: 200,
    minHeight: 80,
    frame: false,
    backgroundColor: '#050d1a',
    alwaysOnTop: true,
    resizable: true,
    title: '모치의 귀신 파인더',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  // 게임(창 모드 전체화면) 위에도 떠 있도록 최상위 레벨 지정
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setOpacity(fullOpacity);
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
}

function send(channel, ...args) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
}

// 미니 모드: 화면 오른쪽 위 작은 반투명 창, 마우스 클릭은 게임으로 통과
function setCompact(on) {
  if (on === compact) return;
  compact = on;
  if (on) {
    fullBounds = win.getBounds();
    const wa = workArea();
    win.setResizable(false);
    win.setBounds({ x: wa.x + wa.width - COMPACT_W - 12, y: wa.y + 12, width: COMPACT_W, height: 240 });
    win.setOpacity(compactOpacity);
    win.setIgnoreMouseEvents(true);
    win.setFocusable(false);
  } else {
    win.setFocusable(true);
    win.setIgnoreMouseEvents(false);
    win.setResizable(true);
    if (fullBounds) win.setBounds(fullBounds);
    win.setOpacity(fullOpacity);
  }
  win.setAlwaysOnTop(true, 'screen-saver');
  if (!win.isVisible()) win.showInactive();
  send('mode', on ? 'compact' : 'full');
}

// ---------- 자동 업데이트 (GitHub Releases) ----------
// 설치형에서만 동작. 포터블 exe와 개발 실행(npm start)에서는 건너뜀.
let updateInfo = { state: 'idle' };
function sendUpdate(info) { updateInfo = info; send('update', info); }
function setupAutoUpdate() {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR) return;
  if (isMac) {
    // 맥은 애플 개발자 서명이 없으면 자동 설치가 막혀서, 새 버전 알림 + 다운로드 페이지 열기만 지원
    autoUpdater.autoDownload = false;
    autoUpdater.on('update-available', i => sendUpdate({ state: 'available', version: i.version }));
    autoUpdater.on('error', () => {});
    const check = () => autoUpdater.checkForUpdates().catch(() => {});
    setTimeout(check, 5000);
    setInterval(check, 2 * 60 * 60 * 1000);
    return;
  }
  autoUpdater.autoDownload = true;          // 새 버전이 있으면 조용히 받아둠
  autoUpdater.autoInstallOnAppQuit = true;  // 프로그램을 끌 때 자동 적용
  autoUpdater.on('update-available', i => sendUpdate({ state: 'downloading', version: i.version }));
  autoUpdater.on('download-progress', p => sendUpdate({ ...updateInfo, state: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', i => sendUpdate({ state: 'ready', version: i.version }));
  autoUpdater.on('error', () => {});        // 인터넷이 없거나 GitHub 접속 실패 시 조용히 무시
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 5000);                  // 켜고 5초 뒤 확인
  setInterval(check, 2 * 60 * 60 * 1000);   // 켜둔 동안 2시간마다 확인
}

// 두 번 실행하면 단축키가 충돌하므로 이미 켜진 창을 보여줌
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
  if (!win) return;
  if (compact) setCompact(false);
  win.show(); win.focus();
});

app.whenReady().then(() => {
  createWindow();

  // 게임 중에도 동작하는 전역 단축키
  globalShortcut.register('F7', () => setCompact(!compact));   // 미니 모드 전환
  globalShortcut.register('F8', () => send('hotkey', 'tap'));  // 발소리 탭
  globalShortcut.register('F9', () => send('hotkey', 'reset'));// 발소리 초기화
  globalShortcut.register('F6', () => send('hotkey', 'smudge'));// 향초 타이머 시작
  globalShortcut.register('F5', () => send('hotkey', 'hunt'));  // 향초 후 헌팅 시작 기록
  globalShortcut.register('F10', () => {                       // 창 보이기/숨기기
    if (win.isVisible()) win.hide();
    else { win.showInactive(); win.setAlwaysOnTop(true, 'screen-saver'); }
  });
  // 숫자패드 1~7: 증거 토글, 0: 새 조사
  for (let i = 1; i <= 7; i++) globalShortcut.register(`num${i}`, () => send('hotkey', `ev${i}`));
  globalShortcut.register('num0', () => send('hotkey', 'newgame'));
  // 맥 키보드는 숫자패드가 없는 경우가 많아서 Control+Option+숫자도 같이 지원
  if (isMac) {
    for (let i = 1; i <= 7; i++) globalShortcut.register(`Control+Alt+${i}`, () => send('hotkey', `ev${i}`));
    globalShortcut.register('Control+Alt+0', () => send('hotkey', 'newgame'));
  }

  setupAutoUpdate();
  ipcMain.handle('update-status', () => updateInfo);
  ipcMain.on('install-update', () => {
    if (updateInfo.state !== 'ready') return;
    globalShortcut.unregisterAll();
    autoUpdater.quitAndInstall(true, true);   // 조용히 설치 후 다시 실행
  });
  ipcMain.on('open-download', () => shell.openExternal(RELEASES_URL));
  ipcMain.handle('app-version', () => app.getVersion());

  ipcMain.on('close', () => app.quit());
  ipcMain.on('hide', () => win.hide());
  ipcMain.on('compact', () => setCompact(true));
  ipcMain.on('opacity', (_e, v) => {
    fullOpacity = Math.max(0.3, Math.min(1, v));
    if (!compact) win.setOpacity(fullOpacity);
  });
  // 미니 모드에서 내용 높이에 맞춰 창 크기 조절
  ipcMain.on('fit', (_e, h) => {
    if (!compact) return;
    const b = win.getBounds();
    win.setBounds({ ...b, height: Math.max(80, Math.min(Math.ceil(h), workArea().height - 24)) });
  });
  ipcMain.handle('toggle-pin', () => {
    const next = !win.isAlwaysOnTop();
    win.setAlwaysOnTop(next, 'screen-saver');
    return next;
  });
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
