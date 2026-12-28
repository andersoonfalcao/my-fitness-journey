"""Drives the debug app on a running emulator, with a fake band and a fake server. Usage: run.py forma.apk banda.apk musica.apk outdir"""
import http.server, json, re, subprocess, sys, threading, time, datetime
app, band, player, out = sys.argv[1:5]
status, got = 401, []
served = []  # every address asked for
page, orders = [], []  # what the app told the test page, and what the page should ask it

# Stands in for the site (src/lib/android-bridge.ts): takes the channel, reports every message, sends what the test orders.
PAGE = """<!DOCTYPE html><title>teste</title><h1>site de teste</h1><script>
let port; const report = (m) => fetch('/pagina', { method: 'POST', body: m });
addEventListener('message', (e) => { if (!e.ports[0]) return; port = e.ports[0]; report(JSON.stringify({ type: 'canal', origin: e.origin }));
  port.onmessage = (m) => report(m.data); port.postMessage(JSON.stringify({ type: 'hello' })); });
setInterval(async () => { const m = await (await fetch('/ordens')).text(); if (m && port) port.postMessage(m); }, 400);
</script>""".encode()


class Server(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path != "/ordens" or "/ordens" not in served: served.append(self.path)
        text = (orders.pop(0) if orders else "").encode() if self.path == "/ordens" else PAGE
        self.send_response(200); self.send_header("Content-Type", "text/html; charset=utf-8"); self.send_header("Content-Length", str(len(text))); self.end_headers(); self.wfile.write(text)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path == "/pagina":
            page.append(body); self.send_response(204); self.end_headers(); return
        got.append((self.headers["Authorization"], body))
        text = ("forma recebeu: 8.000 passos" if status == 200 else "Chave não reconhecida").encode()
        self.send_response(status); self.send_header("Content-Length", str(len(text))); self.end_headers(); self.wfile.write(text)

    def log_message(self, *a): pass


threading.Thread(target=http.server.ThreadingHTTPServer(("127.0.0.1", 8099), Server).serve_forever, daemon=True).start()


def adb(*a, check=True):
    r = subprocess.run(["adb", *a], capture_output=True, text=True, timeout=90)
    if check and r.returncode: raise SystemExit(f"adb {a}: {r.stdout}{r.stderr}")
    return r.stdout


def screen():
    adb("shell", "uiautomator dump /sdcard/u.xml", check=False)
    return adb("shell", "cat /sdcard/u.xml", check=False)


def wait(what, test, secs=40):
    end = time.time() + secs
    while time.time() < end:
        v = test()
        if v: print("ok  ", what, flush=True); return v
        time.sleep(1)
    shot("falha"); print(screen()[:6000]); print(adb("logcat", "-d", "-t", "150", "AndroidRuntime:E", "Banda:*", "HealthConnect*:W", "*:S"))
    print("endereços pedidos:", served[-8:], "| do site:", page[-5:]); print(adb("shell", "logcat -d -b crash,main | grep -E 'Abort message|signal [0-9]+ \\(|  #0[0-6] pc|FATAL' | tail -25", check=False)); print(adb("shell", "dumpsys package com.android.chrome | grep -m1 versionName; cat /data/local/tmp/chrome-command-line", check=False))
    print(adb("shell", "logcat -d | grep -E ' (Forma|TWA|cr_[A-Za-z]+|chromium|TrustedWeb[A-Za-z]*|QualityEnforcer|TwaLauncher) *:' | grep -vE 'cr_media|ariations|ChildProcess|LibraryLoader|UmaRecorder|SplitCompat|Child process' | tail -60", check=False))
    print("forma:", adb("shell", "logcat -d -s Forma:V", check=False)); print(adb("shell", "dumpsys activity services app.forma | grep -E 'ServiceRecord|ConnectionRecord' | head", check=False))
    raise SystemExit("FALHOU " + what)


def shot(name):
    with open(f"{out}/{name}.png", "wb") as f: f.write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True).stdout)


def tap(text):
    m = wait(f"botão “{text}”", lambda: re.search(r'text="%s"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"' % re.escape(text), screen()))
    a, b, c, d = map(int, m.groups()); adb("shell", "input", "tap", str((a + c) // 2), str((b + d) // 2))


saude = lambda: adb("shell", "am start -a android.intent.action.VIEW -d forma://saude")
adb("install", "-r", app); adb("install", "-r", band); adb("reverse", "tcp:8099", "tcp:8099")
adb("shell", "setprop persist.sys.timezone America/Fortaleza", check=False)
# The site and the app talk, and the site controls the music. Chrome skips its first-run screens and trusts the test page.
adb("install", "-r", player)
adb("shell", "echo '_ --disable-fre --no-first-run --no-default-browser-check --disable-digital-asset-link-verification-for-url=http://localhost:8099' > /data/local/tmp/chrome-command-line")
adb("shell", "am set-debug-app --persistent com.android.chrome"); adb("shell", "am force-stop com.android.chrome"); adb("shell", "am force-stop app.forma")
adb("shell", "am start -n fake.music/fake.Player"); time.sleep(2)
adb("shell", "am start -n app.forma/.MainActivity -a android.intent.action.VIEW -d http://localhost:8099/")
wait("o site recebe o canal do app", lambda: any(m["type"] == "canal" for m in page), 90); assert page[0]["origin"] == "android-app://localhost/app.forma", page[0]  # fromApp in src/lib/android-bridge.ts expects this shape
wait("o app responde ao site", lambda: any(m["type"] == "app" for m in page)); shot("6-app")
music = lambda: next((m for m in reversed(page) if m["type"] == "music"), None)
heard = lambda: (adb("logcat", "-d", "-s", "MusicaFalsa").strip().splitlines() or [""])[-1]
order = lambda what: orders.append(json.dumps({"type": "music", "do": what}))
order("start"); wait("sem conexão, o app diz só que o YouTube Music existe", lambda: music() and music()["installed"] and "title" not in music())
order("pause"); wait("pausar sem permissão nenhuma", lambda: "música 0 pausada" in heard())
order("play"); wait("tocar", lambda: "música 0 tocando" in heard())
order("next"); wait("próxima", lambda: "música 1 tocando" in heard())
order("previous"); wait("anterior", lambda: "música 0 tocando" in heard())
time.sleep(35)
order("state"); time.sleep(1)  # the app must still be awake behind Chrome, and tries to connect again
order("next"); wait("ainda responde meio minuto depois", lambda: "música 1 tocando" in heard())
adb("shell", "am start -n fake.music/fake.Player --ez aceita true"); time.sleep(31)
adb("shell", "am start -n app.forma/.MainActivity -a android.intent.action.VIEW -d http://localhost:8099/"); time.sleep(6)
order("start"); m = wait("quando ele aceita a conexão, vem a música", lambda: music() and music().get("title") and music())
assert m["title"] == "Música 1" and m["artist"] == "Artista de teste" and m["playing"] and m["durationMs"] == 214000, m
assert any(str(x.get("image")).startswith("data:image/jpeg;base64,") for x in page), "sem capa"
order("next"); wait("a troca chega sozinha ao site", lambda: music().get("title") == "Música 2")

# Health Connect leaves the first requests of a freshly started phone unanswered: ask again until it is up.
for t in "STEPS ACTIVE_CALORIES_BURNED TOTAL_CALORIES_BURNED SLEEP HEART_RATE EXERCISE".split(): adb("shell", "pm", "grant", "com.mi.health", f"android.permission.health.WRITE_{t}")
wrote = lambda: "gravou" in adb("logcat", "-d", "-s", "Banda")
for _ in range(9):
    adb("shell", "am force-stop com.mi.health"); adb("shell", "am start -n com.mi.health/fake.Band")
    end = time.time() + 20
    while time.time() < end and not wrote(): time.sleep(1)
    if wrote(): break
wait("pulseira falsa gravou no Saúde Connect", wrote)

# Day totals count only the apps on Health Connect's list of sources. Someone allowing the band on Health Connect's own
# screen puts it there; a permission given by adb doesn't, so the test writes the list (1 = activity) with Android stopped.
adb("root"); time.sleep(5); adb("wait-for-device")
db = adb("shell", "find /data/misc_ce /data/system_ce -name healthconnect.db | head -1", check=False).strip()
sql = lambda q: adb("shell", f'sqlite3 {db} "{q}"').strip()
adb("shell", "setprop sys.boot_completed 0; stop"); time.sleep(5)
sql("insert or replace into health_data_category_priority_table (health_data_category, app_id_priority_order) select 1, row_id from application_info_table where package_name = 'com.mi.health'")
adb("shell", f"chown $(stat -c %u:%g $(dirname {db})) {db}*; restorecon {db}*; start")
wait("o Android volta com a pulseira na lista de fontes", lambda: adb("shell", "getprop sys.boot_completed", check=False).strip() == "1", 240)
time.sleep(40); adb("shell", "input", "keyevent", "82"); adb("reverse", "tcp:8099", "tcp:8099")
print("fontes:", sql("select * from health_data_category_priority_table"), flush=True)

saude(); wait("tela pede a leitura", lambda: "Permitir a leitura" in screen()); shot("1-permitir")
tap("Permitir a leitura")
asking = lambda: "app.forma" not in re.findall(r'package="([^"]+)"', screen())[:1]
# Right after the phone's first start Health Connect may close the request on its own; the screen then offers it again.
if wait("o pedido abre, ou a tela oferece de novo", lambda: asking() or "Abrir as permissões" in screen()) and not asking(): time.sleep(10); tap("Permitir a leitura")
wait("o Saúde Connect abre o pedido", asking); time.sleep(2); shot("2-pedido")
adb("shell", "input", "keyevent", "BACK")
for t in "STEPS DISTANCE ACTIVE_CALORIES_BURNED TOTAL_CALORIES_BURNED BASAL_METABOLIC_RATE SLEEP HEART_RATE RESTING_HEART_RATE HEART_RATE_VARIABILITY VO2_MAX EXERCISE HEALTH_DATA_IN_BACKGROUND".split():
    adb("shell", "pm", "grant", "app.forma", f"android.permission.health.READ_{t}")
# The first request opens Health Connect's welcome screen, which Back doesn't always leave.
for p in ("com.google.android.healthconnect.controller", "app.forma"): adb("shell", "am", "force-stop", p)
adb("shell", "input", "keyevent", "HOME"); time.sleep(2); saude()
wait("pede para confirmar a conta", lambda: "Abrir o forma e confirmar" in screen()); shot("3-confirmar")
assert not got, "enviou antes de ligar"

adb("logcat", "-c")
tap("Abrir o forma e confirmar")
link = wait("abre o site com a chave depois do #", lambda: re.search(r"#ligar=([A-Za-z0-9_-]{32})", adb("shell", "run-as app.forma cat shared_prefs/forma.xml", check=False).replace('<string name="key">', "#ligar=")))
key = link.group(1)
wait("o Chrome abre", lambda: "com.android.chrome" in adb("shell", "dumpsys activity activities | grep -m1 topResumedActivity"), 60); time.sleep(6); shot("4-site")

saude(); wait("conta ainda não confirmada: o servidor recusa e a tela continua pedindo", lambda: got and "Abrir o forma e confirmar" in screen())
status = 200; got.clear()
saude(); adb("shell", "input", "keyevent", "HOME"); saude()
wait("ligada", lambda: "Mi Band ligada" in screen()); shot("5-ligada")
auth, body = got[-1]
assert auth == f"Bearer {key}", auth
json.dump(body, open(f"{out}/envio.json", "w"), indent=1)
y = (datetime.datetime.fromisoformat(body["timestamp"]) - datetime.timedelta(days=1)).date().isoformat()
day = lambda k: [r for r in body[k] if r["start_time"].startswith(y + "T00:00")]
assert [r["count"] for r in day("steps")] == [8000], body["steps"]
assert [r["calories"] for r in day("active_calories")] == [609] and [r["calories"] for r in body["active_first"]] == [549], (body["active_calories"], body["active_first"])
assert len(day("total_calories")) == 1 and len(body["total_calories"]) >= 23, body["total_calories"][:3]
s = body["sleep"][0]; assert [x["stage"] for x in s["stages"]] == ["light", "awake", "deep"] and s["metadata"]["data_origin"] == "com.mi.health", s
w = body["exercise"][0]; assert w["type"] == "strength_training" and w["avg_heart_rate_bpm"] == 120 and w["duration_seconds"] == 2400, w
assert len(body["heart_rate"]) == 40, len(body["heart_rate"])
print("ok   o envio traz o dia, a noite e o treino certos")

n = len(got); adb("shell", "input", "keyevent", "HOME"); time.sleep(2)
assert "PERIODIC" in adb("shell", "dumpsys jobscheduler app.forma").upper()
adb("shell", "cmd", "jobscheduler", "run", "-f", "app.forma", "1")
wait("envia sozinho em segundo plano", lambda: len(got) > n)
assert got[-1][1]["steps"], "segundo plano leu vazio"

# Chrome asks for the notifications permission through this screen; adb needs root to open it from outside.
adb("root"); adb("wait-for-device"); adb("logcat", "-c")
adb("shell", "am start -n app.forma/com.google.androidbrowserhelper.trusted.NotificationPermissionRequestActivity")
wait("a tela que pede as notificações existe", lambda: "no channel name" in adb("logcat", "-d", "-s", "Notifications"))
print("TUDO CERTO")
