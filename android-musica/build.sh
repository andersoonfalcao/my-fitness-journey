#!/usr/bin/env bash
# Builds and signs the test APK without the Android SDK or Gradle.
# Needs: apt install aapt apksigner zipalign libandroid-23-java, plus
#   R8_JAR       https://storage.googleapis.com/r8-releases/raw/8.9.35/r8.jar
#   ANDROID_JAR  https://repo1.maven.org/maven2/org/robolectric/android-all/16-robolectric-13921718/ (the .jar)
#   KEYSTORE and KEYSTORE_PASS: the signing key (never in the repository: it is public). Keep the same key, or the
#   phone refuses the update.
# APP_DIR builds another folder with the same layout (the fake player in test/).
# Usage: R8_JAR=… ANDROID_JAR=… KEYSTORE=… KEYSTORE_PASS=… ./build.sh out.apk
set -euo pipefail
out=$(realpath -m "$1")
cd "${APP_DIR:-$(dirname "$0")}"
b=$(mktemp -d); trap 'rm -rf "$b"' EXIT
mkdir -p "$b/gen" "$b/classes" "$b/dex"
aapt package -f -M AndroidManifest.xml -S res -I /usr/share/java/com.android.android-23.jar -J "$b/gen" -F "$b/app.apk" \
  --min-sdk-version 27 --target-sdk-version 35 --version-code "${VERSION_CODE:-1}" --version-name "${VERSION_NAME:-0.1}"
javac -nowarn --release 17 -cp "$ANDROID_JAR" -d "$b/classes" $(find src "$b/gen" -name '*.java')
java -cp "$R8_JAR" com.android.tools.r8.D8 --release --min-api 27 --lib "$ANDROID_JAR" --output "$b/dex" $(find "$b/classes" -name '*.class')
(cd "$b/dex" && aapt add "$b/app.apk" classes.dex > /dev/null)
zipalign -f -p 4 "$b/app.apk" "$out"
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYSTORE_PASS "$out"
apksigner verify --verbose "$out" | head -5
