import { deleteUser, signOut } from "firebase/auth";
import { collection, getDocs, writeBatch } from "firebase/firestore";
import { resetCloudCache } from "./cloud-store";
import { auth, db } from "./firebase";
import { STRAVA_WORKER } from "./strava-types";

/** Firebase only deletes a sign-in that is recent; older than this, the person signs in again first. */
const RECENT_MS = 4 * 60_000;

export class SignInAgain extends Error {
  constructor() { super("Por segurança, entre de novo na sua conta e volte aqui para excluir."); }
}

export const signedInRecently = () => {
  const at = Date.parse(auth().currentUser?.metadata.lastSignInTime ?? "");
  return Number.isFinite(at) && Date.now() - at < RECENT_MS;
};

/**
 * Deletes the account for good: what the server keeps (Strava link, backups, errors, notifications, Health key),
 * every document of the person in Firestore, this device's copies, and the sign-in itself. `step` reports progress.
 */
export async function deleteMyAccount(step: (text: string) => void) {
  const user = auth().currentUser;
  if (!user) throw new Error("Você não está conectado.");
  if (!signedInRecently()) throw new SignInAgain();

  step("Apagando do servidor (Strava, backups, avisos)…");
  const token = await user.getIdToken();
  const res = await fetch(`${STRAVA_WORKER}/account/delete`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: "{}" });
  if (!res.ok) throw new Error("O servidor não respondeu. Nada foi apagado da sua conta; tente de novo.");

  step("Apagando seus registros…");
  const docs = (await getDocs(collection(db(), "users", user.uid, "data"))).docs;
  for (let i = 0; i < docs.length; i += 400) {
    const batch = writeBatch(db());
    for (const d of docs.slice(i, i + 400)) batch.delete(d.ref);
    await batch.commit();
  }

  step("Apagando o acesso…");
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("forma.")) localStorage.removeItem(k);
  } catch { /* blocked storage */ }
  resetCloudCache();
  try {
    await deleteUser(user);
  } catch {
    // The data is gone; only the sign-in is left, and the admin can remove it. Leave the app signed out either way.
    await signOut(auth()).catch(() => undefined);
    throw new Error("Seus dados foram apagados, mas o acesso não. Entre de novo e toque em Excluir para terminar.");
  }
}
