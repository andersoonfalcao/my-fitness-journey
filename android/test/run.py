"""Drives the debug app on a running emulator, with a fake band and a fake server. Usage: run.py forma.apk banda.apk outdir"""
import http.server, json, re, subprocess, sys, threading, time, datetime
app, band, out = sys.argv[1:4]
status, got = 401, []


class Server(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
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
    raise SystemExit("FALHOU " + what)


def shot(name):
    with open(f"{out}/{name}.png", "wb") as f: f.write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True).stdout)


def tap(text):
    m = wait(f"botão “{text}”", lambda: re.search(r'text="%s"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"' % re.escape(text), screen()))
    a, b, c, d = map(int, m.groups()); adb("shell", "input", "tap", str((a + c) // 2), str((b + d) // 2))


saude = lambda: adb("shell", "am start -a android.intent.action.VIEW -d forma://saude")
adb("install", "-r", app); adb("install", "-r", band); adb("reverse", "tcp:8099", "tcp:8099")
adb("shell", "setprop persist.sys.timezone America/Fortaleza", check=False)
for t in "STEPS TOTAL_CALORIES_BURNED SLEEP HEART_RATE EXERCISE".split(): adb("shell", "pm", "grant", "com.mi.health", f"android.permission.health.WRITE_{t}")
adb("shell", "am start -n com.mi.health/fake.Band")
wait("pulseira falsa gravou no Saúde Connect", lambda: "gravou" in adb("logcat", "-d", "-s", "Banda"))

saude(); wait("tela pede a leitura", lambda: "Permitir a leitura" in screen()); shot("1-permitir")
tap("Permitir a leitura")
wait("o Saúde Connect abre o pedido", lambda: "app.forma" not in re.findall(r'package="([^"]+)"', screen())[:1]); time.sleep(2); shot("2-pedido")
adb("shell", "input", "keyevent", "BACK")
for t in "STEPS DISTANCE ACTIVE_CALORIES_BURNED TOTAL_CALORIES_BURNED BASAL_METABOLIC_RATE SLEEP HEART_RATE RESTING_HEART_RATE HEART_RATE_VARIABILITY VO2_MAX EXERCISE HEALTH_DATA_IN_BACKGROUND".split():
    adb("shell", "pm", "grant", "app.forma", f"android.permission.health.READ_{t}")
adb("shell", "am", "force-stop", "app.forma"); saude()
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
adb("shell", "am start -n app.forma/.MainActivity"); time.sleep(8); shot("6-app")

# Chrome asks for the notifications permission through this screen; adb needs root to open it from outside.
adb("root"); adb("wait-for-device"); adb("logcat", "-c")
adb("shell", "am start -n app.forma/com.google.androidbrowserhelper.trusted.NotificationPermissionRequestActivity")
wait("a tela que pede as notificações existe", lambda: "no channel name" in adb("logcat", "-d", "-s", "Notifications"))
print("TUDO CERTO")
