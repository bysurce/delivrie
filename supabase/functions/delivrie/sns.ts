// Checks that an Amazon SNS message (SES delivery, bounce and complaint events) really comes from Amazon.
//
// Each message is signed with a key whose certificate Amazon publishes at SigningCertURL, on an sns.<region>
// .amazonaws.com host. We rebuild the exact text Amazon signed (https://docs.aws.amazon.com/sns/latest/dg/sns-verify-
// signature-of-message.html), take the public key out of the certificate and verify the signature: SHA-1 for
// SignatureVersion 1, SHA-256 for version 2. The token in the subscription URL stays as a second check.

const CERT_HOST = /^sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?$/;
const keys = new Map<string, Promise<CryptoKey>>();

type Msg = Record<string, unknown>;

/** The text Amazon signed: chosen keys, in this order, each as "Key\nValue\n". */
export function stringToSign(m: Msg): string {
  const fields = m.Type === "Notification"
    ? ["Message", "MessageId", "Subject", "Timestamp", "TopicArn", "Type"]
    : ["Message", "MessageId", "SubscribeURL", "Timestamp", "Token", "TopicArn", "Type"];
  return fields.filter((k) => m[k] !== undefined && m[k] !== null).map((k) => `${k}\n${m[k]}\n`).join("");
}

/** The SubjectPublicKeyInfo bytes inside an X.509 certificate (DER), found by walking its ASN.1. */
export function spkiFromCert(der: Uint8Array): Uint8Array {
  const tlv = (off: number) => {
    let len = der[off + 1], head = 2;
    if (len & 0x80) { const n = len & 0x7f; len = 0; for (let i = 0; i < n; i++) len = len * 256 + der[off + 2 + i]; head = 2 + n; }
    return { tag: der[off], start: off + head, end: off + head + len };
  };
  const cert = tlv(0);
  const tbs = tlv(cert.start);
  let off = tbs.start;
  if (der[off] === 0xa0) off = tlv(off).end; // [0] version
  for (let i = 0; i < 5; i++) off = tlv(off).end; // serial, signature algorithm, issuer, validity, subject
  const spki = tlv(off);
  if (der[off] !== 0x30) throw new Error("certificate has no public key");
  return der.slice(off, spki.end);
}

function pemToDer(pem: string) {
  const b64 = pem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, "").replace(/\s+/g, "");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function keyFor(url: string, hash: "SHA-1" | "SHA-256") {
  const id = `${hash} ${url}`;
  let k = keys.get(id);
  if (!k) {
    k = (async () => {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: "error" });
      if (!res.ok) throw new Error(`certificate download failed (${res.status})`);
      return crypto.subtle.importKey("spki", spkiFromCert(pemToDer(await res.text())), { name: "RSASSA-PKCS1-v1_5", hash }, false, ["verify"]);
    })();
    k.catch(() => keys.delete(id));
    keys.set(id, k);
  }
  return k;
}

/** Resolves to null when the message is genuine, or the reason it isn't. */
export async function snsProblem(m: Msg): Promise<string | null> {
  if (!["Notification", "SubscriptionConfirmation", "UnsubscribeConfirmation"].includes(String(m.Type))) return "unknown message type";
  let cert: URL;
  try { cert = new URL(String(m.SigningCertURL || "")); } catch { return "no signing certificate"; }
  if (cert.protocol !== "https:" || !CERT_HOST.test(cert.hostname) || !cert.pathname.endsWith(".pem")) return `certificate not from Amazon SNS (${cert.hostname})`;
  const v = String(m.SignatureVersion || "1");
  if (v !== "1" && v !== "2") return `unsupported signature version ${v}`;
  if (typeof m.Signature !== "string" || !m.Signature) return "no signature";
  const ts = Date.parse(String(m.Timestamp || ""));
  if (!ts || Math.abs(Date.now() - ts) > 6 * 3600e3 && m.Type !== "Notification") return "stale confirmation";
  try {
    const key = await keyFor(cert.toString(), v === "1" ? "SHA-1" : "SHA-256");
    const sig = Uint8Array.from(atob(m.Signature), (c) => c.charCodeAt(0));
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, sig, new TextEncoder().encode(stringToSign(m)));
    return ok ? null : "signature doesn't match";
  } catch (e) {
    return `couldn't check the signature: ${(e as Error).message}`;
  }
}
