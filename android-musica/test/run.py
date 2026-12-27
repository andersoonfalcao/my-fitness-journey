"""Drives the app on an emulator next to the fake player: access screen, player, controls, playlist. Screenshots go to the log."""
import base64, io, re, subprocess, sys, time
from PIL import Image

APP, YTM = "app.forma.musica", "com.google.android.apps.youtube.music"
failed = []

def adb(*a, raw=False):
    r = subprocess.run(["adb", *a], capture_output=True, timeout=60)
    return r.stdout if raw else (r.stdout + r.stderr).decode(errors="replace")

def sh(c): return adb("shell", c)

def nodes():
    for _ in range(5):
        x = adb("exec-out", "uiautomator dump /dev/tty")
        if "<hierarchy" in x: return [dict(re.findall(r'([\w-]+)="([^"]*)"', n)) for n in re.findall(r"<node [^>]*>", x)]
        time.sleep(1)
    return []

def find(s): return next((n for n in nodes() if s in (n.get("text"), n.get("content-desc"))), None)

def wait(s, t=12):
    end = time.time() + t
    while time.time() < end:
        n = find(s)
        if n: return n
        time.sleep(0.5)

def check(name, ok):
    print(("OK    " if ok else "FALHA ") + name, flush=True)
    if not ok:
        failed.append(name); print([n.get("text") or n.get("content-desc") for n in nodes()])

def tap(s):
    n = wait(s)
    if not n: check("achar " + s, False); return
    a, b, c, d = map(int, re.findall(r"\d+", n["bounds"])); sh(f"input tap {(a + c) // 2} {(b + d) // 2}"); time.sleep(1)

def shot(name):
    im = Image.open(io.BytesIO(adb("exec-out", "screencap", "-p", raw=True))).convert("RGB")
    im.thumbnail((720, 1600)); o = io.BytesIO(); im.save(o, "JPEG", quality=80)
    print(f"SHOT {name} {base64.b64encode(o.getvalue()).decode()}", flush=True)

def top(): return next((l for l in sh("dumpsys activity activities").splitlines() if "ResumedActivity" in l), "")

def open_app(): sh(f"am start -W -n {APP}/.MainActivity"); time.sleep(2)

for apk in sys.argv[1:]: print(adb("install", "-r", apk).strip().splitlines()[-1])
sh("cmd uimode night no"); open_app()
check("tela de acesso", bool(wait("Libere o acesso à música"))); shot("acesso-claro")
tap("1. Liberar acesso às notificações"); time.sleep(2); check("abre a tela de acesso do Android", "settings" in top().lower()); shot("ajuste-android")
sh("input keyevent 4")
print("allow_listener:", sh(f"cmd notification allow_listener {APP}/{APP}.MusicAccess"), sh("settings get secure enabled_notification_listeners")); time.sleep(2); open_app()
check("sem música: convite", bool(wait("Toque aqui, comece uma música e volte"))); shot("sem-musica")
tap("Toque aqui, comece uma música e volte"); time.sleep(2); check("abre o YouTube Music", YTM in top()); open_app()
check("mostra a música", bool(wait("Música de teste um"))); check("mostra o artista", bool(find("Artista de teste"))); shot("player-claro")
tap("Próxima música"); check("próxima", bool(wait("Música de teste dois")))
tap("Música anterior"); check("anterior", bool(wait("Música de teste um")))
tap("Pausar"); check("pausa", bool(wait("Tocar"))); tap("Tocar"); check("toca", bool(wait("Pausar")))
sh(f"am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'Treino\\ https://music.youtube.com/playlist?list=PLabc' -n {APP}/.MainActivity")
check("playlist compartilhada", bool(wait("https://music.youtube.com/playlist?list=PLabc")))
tap("Abrir no YouTube Music"); time.sleep(2); check("abre a playlist", YTM in top() and bool(wait("Aberto com https://music.youtube.com/playlist?list=PLabc"))); open_app()
tap("Tentar tocar sem sair daqui"); check("tocar sem sair", bool(wait("A música mudou sem sair daqui.", 20)))
sh("cmd uimode night yes"); time.sleep(3); open_app(); check("tema escuro", bool(wait("Artista de teste"))); shot("player-escuro")
crash = sh("logcat -d -b crash"); check("sem travar", APP not in crash)
if APP in crash: print(crash[-4000:])
sys.exit(1 if failed else 0)
