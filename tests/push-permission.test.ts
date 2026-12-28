import { afterEach, describe, expect, test } from "bun:test";
import { askPermission } from "../src/lib/push";

const real = globalThis.Notification;
const fake = (permission: string, request: () => Promise<string>) => {
  const n = { permission, requestPermission: request };
  (globalThis as { Notification: unknown }).Notification = n;
  return n;
};
afterEach(() => { (globalThis as { Notification: unknown }).Notification = real; });
const never = () => new Promise<string>(() => undefined);

describe("permissão das notificações", () => {
  test("já dada: não pergunta de novo", async () => {
    fake("granted", never);
    expect(await askPermission()).toBe("granted");
  });
  test("pergunta que nunca responde, permissão dada nos ajustes: segue", async () => {
    const n = fake("default", never);
    setTimeout(() => { n.permission = "granted"; }, 20);
    expect(await askPermission(1000, 5)).toBe("granted");
  });
  test("sem resposta nenhuma: avisa em vez de ficar girando", async () => {
    fake("default", never);
    expect(askPermission(30, 5)).rejects.toThrow("não respondeu");
  });
  test("recusa chega como recusa", async () => {
    fake("default", async () => "denied");
    expect(await askPermission()).toBe("denied" as NotificationPermission);
  });
});
