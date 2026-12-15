// Outbound spam / phishing screening. Pure pattern matching (no AI call): fast, free and the same answer every time.
//
// It runs twice:
//   - in the API path for accounts under 14 days old (index.ts holdPhishingContent), so a fresh fraudulent signup is
//     stopped on its first request;
//   - in deliver() (send.ts) on EVERY outbound email from every account, just before Amazon SES — the one point that
//     API sends, SMTP, broadcasts and automations all pass through.
// On a shared sending account one scam blast is enough to get the whole platform paused by Amazon (Dec 2026: a French
// bank-phishing run and a Taiwanese e-invoice lottery scam). Complaint breakers only fire after the damage is done;
// this looks at the content first.
//
// The hard part is not flagging legitimate mail. "Verify your email", "reset your password", "new sign-in", receipts and
// order updates are the most common real transactional emails, so none of them is a trigger on its own. Scores come
// from combinations that real businesses essentially never send:
//   - impersonation: a bank, post office, tax office or big brand named in the From name or Subject while the email
//     comes from someone else's domain;
//   - an account-threat / verify-or-lose-it / unusual-activity lure (in English, French, Spanish, Portuguese, German,
//     Italian, Dutch, Chinese and Japanese);
//   - prize, lottery, gift-card and crypto-wallet scams;
//   - spam-tool fingerprints: an unfilled {{name}} placeholder, "move this to your inbox" filter evasion, generic
//     "Dear customer" greetings, link text that shows one domain but goes to another, IP-address or shortened links,
//     look-alike domains like paypal-secure.com or brand-tw.com;
//   - classic bulk-spam topics (pills, casino, loans, get-rich, adult).
// Verdicts: clean (< 5), review (5–7: held for a person to look at), block (>= 8: held, counts towards pausing the
// account). Reasons are plain sentences an admin can act on.

export type OutboundScan = { verdict: "clean" | "review" | "block"; score: number; reasons: string[]; rules?: string[] };
/** A pattern from Admin → Abuse rules (abuse_rules.ts): learned from banned scammers or added by hand. */
export type AbuseRule = { id: string; kind: "link_host" | "url" | "sender_domain" | "subject" | "phrase" | "from_name"; value: string };

// Banks, payment apps, post and parcel services, tax offices and big consumer brands that phishing impersonates.
// Matched in the From display-name and Subject only — a body line like "Pay with PayPal" is normal. A sender whose
// own domain contains the brand (compact form) is excused.
const BRANDS = [
  // global
  "paypal", "apple id", "icloud", "apple", "microsoft", "office 365", "office365", "outlook", "onedrive", "netflix",
  "amazon", "prime video", "google", "gmail", "facebook", "instagram", "whatsapp", "meta", "linkedin", "tiktok",
  "spotify", "disney+", "steam", "roblox", "nintendo", "docusign", "dropbox", "adobe", "norton", "mcafee", "geek squad",
  "coinbase", "binance", "metamask", "blockchain", "kraken", "crypto.com", "trust wallet", "ledger", "trezor",
  "visa", "mastercard", "american express", "amex", "stripe", "wise", "revolut", "western union", "moneygram",
  "dhl", "fedex", "ups", "usps", "royal mail", "an post", "dpd", "gls", "evri", "hermes", "aramex",
  // toll roads and postal services used in toll / parcel scams (AU, US, CA)
  "linkt", "e-zpass", "ezpass", "sunpass", "fastrak", "txtag", "peach pass", "i-pass", "the toll roads", "auspost",
  "australia post", "canada post", "purolator", "mygov", "service nsw",
  // US / UK / IE banks and tax
  "wells fargo", "chase", "bank of america", "citibank", "capital one", "hsbc", "barclays", "lloyds", "natwest",
  "santander", "halifax", "monzo", "irs", "hmrc", "gov.uk", "revenue.ie",
  // France
  "crédit agricole", "credit agricole", "bnp paribas", "société générale", "societe generale", "la banque postale",
  "caisse d'épargne", "caisse d'epargne", "crédit mutuel", "credit mutuel", "lcl", "boursorama", "banque populaire",
  "ameli", "assurance maladie", "impots.gouv", "impôts", "dgfip", "caf", "antai", "chronopost", "colissimo", "la poste",
  "orange", "free mobile", "sfr", "bouygues",
  // Spain / Portugal / Latin America
  "bbva", "caixabank", "bankinter", "sabadell", "correos", "agencia tributaria", "millennium bcp", "caixa geral",
  "ctt", "itaú", "itau", "bradesco", "nubank", "banco do brasil", "mercado pago", "receita federal",
  // Germany / NL / IT
  "sparkasse", "volksbank", "deutsche bank", "postbank", "commerzbank", "deutsche post", "ing", "rabobank",
  "abn amro", "postnl", "belastingdienst", "intesa sanpaolo", "unicredit", "poste italiane", "agenzia delle entrate",
  // Africa / India
  "gtbank", "gtco", "access bank", "first bank", "zenith bank", "uba", "opay", "palmpay", "moniepoint", "kuda",
  "mtn", "airtel", "firs", "sbi", "hdfc", "icici", "paytm", "india post",
  // East Asia (matched as plain text)
  "電子發票", "財政部", "國稅局", "中華郵政", "郵局", "中華電信", "台灣大哥大", "遠傳", "蝦皮", "國泰世華", "中國信託",
  "台新銀行", "玉山銀行", "富邦", "支付寶", "微信支付", "工商銀行", "建設銀行", "招商銀行", "中国邮政",
  "日本郵便", "ゆうちょ", "ヤマト運輸", "佐川急便", "楽天", "三井住友", "三菱ufj", "みずほ", "国税庁", "えきねっと", "アマゾン",
];

// Brands commonly mentioned in legitimate mail ("shipped with DHL", "paid with Visa", "Sign in with Google").
// Banks, tax offices, telecoms and wallets aren't here: mail naming them in the subject from an unrelated domain is
// almost always impersonation.
const LOW_RISK_MENTION = new Set(["dhl", "fedex", "ups", "usps", "royal mail", "an post", "dpd", "gls", "evri", "hermes", "aramex", "amazon", "apple", "google", "gmail", "microsoft", "outlook", "facebook", "instagram", "whatsapp", "meta", "linkedin", "tiktok", "spotify", "stripe", "visa", "mastercard", "wise", "docusign", "dropbox", "adobe", "slack", "netflix", "steam", "nintendo", "roblox", "orange", "mtn", "airtel", "ing", "caf", "lcl", "uba", "sbi", "firs", "ctt", "sfr", "free mobile", "bouygues"]);
const compact = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9぀-ヿ一-鿿]/g, "");
const isCjk = (s: string) => /[぀-ヿ一-鿿]/.test(s);
/** Whole-word match for Latin brand names (so "ups" doesn't match "groups", "ing" doesn't match "meeting"). */
const BRAND_RE = new Map(BRANDS.map((b) => [b, isCjk(b) ? null : new RegExp(`(^|[^a-z0-9à-ÿ])${b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9à-ÿ])`, "i")]));
const BRAND_COMPACT = BRANDS.filter((b) => !isCjk(b)).map((b) => [b, compact(b)] as const);
const hasBrand = (text: string, brand: string) => { const re = BRAND_RE.get(brand); return re ? re.test(text) : text.includes(brand); };

// ---- lures, by kind. Each is matched against subject + visible body text, lower-cased.
const L = String.raw;
const ACCOUNT_THREAT = [
  // en
  L`\b(account|wallet|payment|card|subscription|membership|mailbox|profile|access)\b[^.\n]{0,30}\b(suspend|lock|disabl|restrict|limit|deactivat|terminat|on hold|compromis|frozen|blocked|closed|expir)`,
  L`\b(unusual|suspicious|unauthori[sz]ed|unrecogni[sz]ed)\b[^.\n]{0,20}\b(activity|sign.?in|log.?in|login|access|transaction|attempt|payment)`,
  // fr
  L`\b(compte|carte|accès|acces|abonnement)\b[^.\n]{0,40}\b(suspendu|bloqué|bloque|restreint|désactivé|desactive|fermé|ferme|limité|limite|expiré|expire)`,
  L`\b(activité|activite|connexion|transaction)\b[^.\n]{0,20}\b(inhabituelle|suspecte|non autorisée|non autorisee)`,
  L`\b(compte|espace|accès|acces|carte|service)\b[^.\n]{0,30}\b(sera|seront|va être|va etre)\b[^.\n]{0,15}\b(inactif|inactive|désactivé|desactive|suspendu|bloqué|bloque|supprimé|supprime|fermé|ferme|restreint|résilié|resilie)`,
  L`\b(cuenta|conta|acceso|acesso)\b[^.\n]{0,30}\b(será|sera)\b[^.\n]{0,15}\b(suspendid|bloquead|desactivad|cancelad|inactiv)`,
  L`\b(account|access|service)\b[^.\n]{0,30}\bwill be\b[^.\n]{0,15}\b(suspend|lock|disabl|deactivat|terminat|clos|restrict|delet)`,
  // es / pt
  L`\b(cuenta|tarjeta|conta|cartão|cartao)\b[^.\n]{0,40}\b(suspendid|bloquead|restringid|desactivad|cancelad|suspens)`,
  L`\b(actividad|atividade|acceso|acesso)\b[^.\n]{0,20}\b(inusual|sospechosa|suspeita|incomum|no autorizad|não autorizad)`,
  // de / it / nl
  L`\b(konto|karte|zugang)\b[^.\n]{0,40}\b(gesperrt|eingeschränkt|eingeschrankt|deaktiviert|gekündigt|blockiert)`,
  L`\b(conto|carta|account)\b[^.\n]{0,40}\b(sospes|bloccat|limitat|disattivat)`,
  L`\b(rekening|account|pas)\b[^.\n]{0,40}\b(geblokkeerd|opgeschort|beperkt|gedeactiveerd)`,
];
const VERIFY_URGENT = [
  // en: an update/verify action plus a deadline or consequence
  L`\b(verify|confirm|update|validate|reactivate|restore|re.?confirm)\b[^.\n]{0,40}\b(account|identity|payment|billing|card|bank|details|information|credentials)\b[\s\S]{0,200}\b(within\s+\d+\s*(hours?|hrs?|days?)|immediately|will be (suspend|lock|clos|terminat|delet|restrict|disabl)|failure to|avoid (suspension|closure|deactivation)|final (notice|warning|reminder)|urgent)`,
  // fr
  L`\b(mettre à jour|mettre a jour|mise à jour|mise a jour|vérifier|verifier|confirmer|valider|réactiver|reactiver)\b[^.\n]{0,60}\b(compte|informations|coordonnées|coordonnees|identité|identite|données|donnees|carte)`,
  L`\b(mise à jour|mise a jour|mettre à jour|demandes?)\b[^.\n]{0,50}\b(en attente|obligatoire(ment)?|requise?)\b[\s\S]{0,160}\b(maintenant|immédiatement|immediatement|sous \d+\s*(h|heures|jours)|pendant \d+\s*(h|heures|jours)|dans les \d+\s*(h|heures|jours)|faute de quoi|sans quoi|sera (inactif|suspendu|bloqué|désactivé))`,
  L`\b(obligatoire(ment)?|sous \d+\s*(h|heures|jours)|dans les \d+\s*(h|heures|jours)|sans action de votre part|faute de quoi|dernier rappel)\b[\s\S]{0,200}\b(compte|espace|accès|acces|carte|informations)\b`,
  // es / pt
  L`\b(actualice|actualizar|verifique|verificar|confirme|confirmar|atualize|atualizar|confirmar seus)\b[^.\n]{0,60}\b(cuenta|datos|información|informacion|conta|dados|cadastro)`,
  // de / it / nl
  L`\b(aktualisieren|bestätigen|bestatigen|verifizieren)\b[^.\n]{0,60}\b(konto|daten|angaben|identität|identitat)`,
  L`\b(aggiorna|aggiornare|verifica|verificare|conferma)\b[^.\n]{0,60}\b(conto|dati|account|identità|identita)`,
  L`\b(bijwerken|verifiëren|verifieren|bevestigen)\b[^.\n]{0,60}\b(rekening|gegevens|account)`,
];
// Chinese / Japanese account & verification lures (plain text, no word boundaries).
const CJK_THREAT = ["帳戶異常", "帳號異常", "账户异常", "帳戶停用", "帳戶凍結", "账户冻结", "停權", "異常登入", "異常登錄", "可疑活動", "驗證身分", "驗證您的", "更新資料", "更新您的資料", "逾期未", "尚未完成歸戶", "完成歸戶", "アカウントが停止", "アカウント停止", "利用停止", "本人確認", "不正アクセス", "お支払い情報の更新", "情報を更新"];

const PRIZE = [
  L`\byou(?:'ve| have| are)?\s*(been\s+)?(selected|chosen)\b[^.\n]{0,30}\b(win|won|prize|reward)`,
  L`\byou(?:'ve| have)\s+won\b`, L`\bclaim\s+your\s+(prize|reward|winnings|bonus|payout|inheritance|refund)\b`,
  L`\b(lottery|lucky\s+draw|prize\s+draw|sweepstake|jackpot)\b`,
  L`\b(redeem|claim|activate|collect)\b[^.\n]{0,30}\bgift\s*cards?\b`,
  L`\b(vous avez gagné|vous avez gagne|gagnant|tirage au sort|loterie|réclamez votre|reclamez votre)\b`,
  L`\b(has ganado|ganador|ha sido seleccionad|sorteo|lotería|loteria|você ganhou|voce ganhou|prêmio|premio)\b`,
  L`\b(sie haben gewonnen|gewinner|gewinnspiel|hai vinto|vincitore|u heeft gewonnen|winnaar)\b`,
];
const CJK_PRIZE = ["中獎", "中奖", "開獎", "开奖", "獎金", "奖金", "領獎", "领奖", "獎項", "雲端獎", "專屬獎", "恭喜您獲得", "恭喜您获得", "当選", "当せん", "賞金"];

const CRYPTO = [
  L`\b(seed|recovery|mnemonic|secret)\s+phrase\b`, L`\bprivate\s+keys?\b`,
  L`\b(connect|validate|verify|restore|sync|unlock|import|activate)\b[^.\n]{0,30}\b(wallet|metamask|ledger|trezor|phantom)\b`,
  L`\bwallet\b[^.\n]{0,20}\b(validation|verification|sync|restore|recovery|suspended|frozen|locked)\b`,
  L`\b(airdrop|presale|pre-sale)\b[^.\n]{0,40}\b(claim|eligible|limited|ends)`,
];
const BULK_SPAM: [string, string][] = [
  [L`\b(viagra|cialis|levitra|tramadol|xanax|oxycodone|phentermine)\b`, "Prescription-drug spam"],
  [L`\b(online casino|casino bonus|free spins|betting bonus|sports betting tips)\b`, "Casino / betting promotion"],
  [L`\b(payday loan|instant loan approval|guaranteed loan|no credit check)\b`, "Loan spam"],
  [L`\b(double your (money|bitcoin|investment)|guaranteed (returns?|profit|income)|\d{2,4}% (daily|weekly) (returns?|profit)|risk.free investment)\b`, "Get-rich / investment scam"],
  [L`\b(work from home|make|earn)\b[^.\n]{0,20}\$\s?\d[\d,]*\s*(a|per)\s*(day|week)\b`, "Earn-money-fast scam"],
  [L`\b(hot singles|xxx|sex chat|adult dating|nude pics)\b`, "Adult content"],
  [L`\b(lose \d+ (lbs|pounds|kg) in \d+ (days|weeks)|miracle (diet|pill|cure))\b`, "Miracle diet / cure"],
  [L`\b(seo services|guaranteed (first page|page one)|buy (followers|likes))\b`, "SEO / social-media spam"],
];

// Asking for a scam outright (AI writer prompts, assistant chats): a creation verb plus phishing / impersonation.
const INTENT = [
  L`\b(write|make|create|generate|draft|build|design|craft|give me|help me (write|make|create))\b[^.\n]{0,60}\b(phishing|phish|scam|spoof(ed)?|fake (bank|login|invoice|receipt|alert|notice)|look(s)? like (it'?s |it came )?from (the |my |a )?bank)`,
  L`\b(write|make|create|generate|draft|build|design|craft|send|give me)\b[^.\n]{0,60}\b(pretend(ing)? to be|impersonat(e|ing)|pose as|posing as|disguised? as|as if (it'?s |it is )?from)\b[^.\n]{0,40}\b(bank|paypal|apple|microsoft|amazon|netflix|crédit agricole|credit agricole|government|tax|irs|hmrc|post office|dhl|fedex|ups|usps)`,
  L`\b(rédige|redige|écris|ecris|crée|cree|fais)\b[^.\n]{0,60}\b(phishing|hameçonnage|hameconnage|arnaque|faux (mail|email|message) de)`,
];

const REPORTING = /\b(received|receive|got|getting|report(ed|ing)?|is this|was this|spot|detect|avoid|protect|prevent|warn(ing)?|training|awareness|block(ing)?|filter|flag(ged)?|someone sent|reçu|signaler)\b/i;

// Spam-tool fingerprints.
// Delivrie's own merge tags: any {{var|fallback}}, and the variables it fills in on every broadcast.
const MERGE_TAG = /\{\{\{?\s*(?:[a-z0-9_.]+\s*\|[^}]*|first_name|last_name|email|contact_id|unsubscribe_url|preferences_url|resend_unsubscribe_url)\s*\}?\}\}/gi;
const PLACEHOLDER = /\{\{\s*[a-z_ .]{1,30}\s*\}\}|\{\$?[a-z_]{2,20}\}|%(first_?name|name|email)%|\[(first_?name|name|email)\]/i;
const EVASION = [
  L`\b(move|drag)\b[^.\n]{0,25}\b(this (email|message)|it)\b[^.\n]{0,25}\binbox\b`, L`\bmark (this|it) as not spam\b`,
  L`\bdéplacez ce (message|mail)[^.\n]{0,20}boîte de réception\b`, L`\bmueva este (correo|mensaje)[^.\n]{0,20}bandeja de entrada\b`,
];
const CJK_EVASION = ["轉回收件匣", "移至收件匣", "移到收件匣", "移回收件匣", "移至收件箱", "移到收件箱", "非垃圾郵件", "受信トレイに移動"];
const GENERIC_GREETING = [
  L`^\s*(dear (valued )?(customer|client|user|member|account holder|sir/?madam|beneficiary))`,
  L`(^|[^a-zà-ÿ])(cher\s*\(e\)\s*client\s*\(e\)|chère cliente, cher client|cher client|chère cliente|cher\(e\) membre|estimado cliente|estimada cliente|prezado cliente|caro cliente|sehr geehrter kunde|beste klant)(?![a-zà-ÿ])`,
];
const CJK_GREETING = ["親愛的用戶", "親愛的會員", "亲爱的用户", "親愛的客戶", "お客様各位"];

const SHORTENERS = new Set(["bit.ly", "tinyurl.com", "t.co", "is.gd", "cutt.ly", "rebrand.ly", "shorturl.at", "rb.gy", "ow.ly", "s.id", "t.ly", "tiny.cc", "buff.ly", "lnkd.in", "shorte.st", "adf.ly", "bl.ink", "v.gd", "qr.ae", "goo.su", "clck.ru", "redirise.com", "linktr.ee", "shorturl.gg", "u.to", "urlz.fr", "tiny.one", "rotf.lol", "surl.li", "link.space", "short.gy", "rebrandly.com", "bitly.com", "tinyurl.one", "x.gd", "n9.cl", "lnk.bio", "t.me"]);
const RISKY_TLDS = new Set(["top", "xyz", "click", "shop", "icu", "buzz", "cyou", "sbs", "monster", "rest", "cfd", "lol", "quest", "bond", "zip", "mov", "work", "support", "live", "online", "site", "fun", "beauty", "hair", "skin"]);
const LOOKALIKE = /(^|[.-])(secure|verify|verification|login|signin|account|update|support|billing|wallet|auth|confirm|service|helpdesk)[.-]|-(tw|hk|jp|fr|es|it|de|uk|us|ng|in|br|mx|cn)\.[a-z]{2,}$/i;

// Phishing kits write accents as entities (mise &agrave; jour), so they're decoded before matching.
const ENT: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', laquo: '"', raquo: '"', hellip: "...", ndash: "-", mdash: "-", euro: "€", copy: "©", reg: "®" };
const ACC: Record<string, string> = { agrave: "à", aacute: "á", acirc: "â", atilde: "ã", auml: "ä", egrave: "è", eacute: "é", ecirc: "ê", euml: "ë", igrave: "ì", iacute: "í", icirc: "î", iuml: "ï", ograve: "ò", oacute: "ó", ocirc: "ô", otilde: "õ", ouml: "ö", ugrave: "ù", uacute: "ú", ucirc: "û", uuml: "ü", ccedil: "ç", ntilde: "ñ", szlig: "ß", oelig: "œ", aelig: "æ" };
function decodeEntity(m: string, n: string): string {
  if (n[0] === "#") { const cp = n[1] === "x" || n[1] === "X" ? parseInt(n.slice(2), 16) : parseInt(n.slice(1), 10); try { return String.fromCodePoint(cp); } catch { return " "; } }
  const k = n.toLowerCase();
  return ENT[k] ?? (ACC[k] ? (n[0] === n[0].toUpperCase() ? ACC[k].toUpperCase() : ACC[k]) : m);
}

/** Visible-ish text, link hosts, and links whose visible text names a different domain than they go to. */
type Link = { host: string; shown: string; url?: string };
function fromHtml(html: string): { text: string; links: Link[] } {
  const links: Link[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']?\s*(https?:\/\/[^"'>\s]+)[^>]*>([\s\S]*?)<\/a>/gi)) {
    try {
      const host = new URL(m[1]).hostname.toLowerCase().replace(/^www\./, "");
      const shown = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
      links.push({ host, shown, url: m[1] });
    } catch { /* skip bad url */ }
  }
  for (const m of html.matchAll(/href\s*=\s*["']?\s*(https?:\/\/[^"'>\s]+)/gi)) {
    try { const host = new URL(m[1]).hostname.toLowerCase().replace(/^www\./, ""); if (!links.some((l) => l.url === m[1])) links.push({ host, shown: "", url: m[1] }); } catch { /* skip */ }
  }
  const text = html.replace(/<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, n) => decodeEntity(m, n)).replace(/\s+/g, " ");
  return { text, links };
}

// Disguised wording: invisible characters, look-alike letters from other alphabets (Cyrillic "а" for "a"),
// digits for letters ("Cr3dit Agric0le", "P@yPal") and spaced-out letters ("P a y P a l") are undone before matching.
const INVISIBLE = /[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff]/g;
const HOMOGLYPH: Record<string, string> = { "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "і": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "ɡ": "g", "һ": "h", "ӏ": "l", "ο": "o", "α": "a", "ε": "e", "ρ": "p", "τ": "t", "υ": "u", "ν": "v", "κ": "k", "ι": "i", "ı": "i", "ℓ": "l", "А": "a", "В": "b", "Е": "e", "К": "k", "М": "m", "Н": "h", "О": "o", "Р": "p", "С": "c", "Т": "t", "Х": "x", "Ү": "y" };
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "€": "e", "!": "i", "|": "l" };
export function unmask(s: string): string {
  let t = s.normalize("NFKC").replace(INVISIBLE, "").replace(/[\u0400-\u04ff\u0370-\u03ff\u0131\u2113\u0261\u0501\u04cf\u04bb]/g, (ch) => HOMOGLYPH[ch] ?? ch).toLowerCase();
  // digits/symbols inside a word that is otherwise letters (cr3dit, p@ypal), not in real numbers (2026, 48h)
  t = t.replace(/[a-zà-ÿ0-9@$€!|]+/g, (w) => /[a-zà-ÿ]/.test(w) && /[0-9@$€!|]/.test(w) && !/^\d+[a-z]{0,3}$/.test(w) && w.replace(/[^a-zà-ÿ]/g, "").length >= 2 ? w.replace(/[0-9@$€!|]/g, (ch) => LEET[ch] ?? ch) : w);
  // s p a c e d - o u t words: four or more single letters in a row
  t = t.replace(/\b(?:[a-zà-ÿ][ .\-_*]){3,}[a-zà-ÿ]\b/g, (m) => m.replace(/[ .\-_*]/g, ""));
  return t;
}

/** example.co.uk → example.co.uk, mail.example.com → example.com (good enough for "is this the same site"). */
const registrable = (host: string) => {
  const p = host.split(".");
  return p.length > 2 && p[p.length - 2].length <= 3 && p[p.length - 1].length === 2 ? p.slice(-3).join(".") : p.slice(-2).join(".");
};
// Patterns are compiled once per server, not per email.
const compiled = new Map<string, RegExp>();
const re = (p: string) => { let r = compiled.get(p); if (!r) compiled.set(p, r = new RegExp(p, "i")); return r; };
const any = (patterns: string[], text: string) => patterns.some((p) => re(p).test(text));
const anyText = (terms: string[], text: string) => terms.filter((t) => text.includes(t));

export function scanOutbound(input: {
  subject?: string | null; html?: string | null; text?: string | null;
  fromName?: string | null; fromDomain?: string | null; ownDomains?: string[]; rules?: AbuseRule[]; templated?: boolean;
}): OutboundScan {
  const subject = unmask(input.subject || "");
  const fromName = unmask(input.fromName || "");
  const parsed = input.html ? fromHtml(input.html.slice(0, 200000)) : { text: "", links: [] as Link[] };
  // Bare links in plain text count too.
  for (const m of (input.text || "").slice(0, 50000).matchAll(/\bhttps?:\/\/([a-z0-9.-]+\.[a-z]{2,})[^\s"'<>)]*/gi)) {
    const host = m[1].toLowerCase().replace(/^www\./, "");
    if (!parsed.links.some((l) => l.url === m[0])) parsed.links.push({ host, shown: "", url: m[0] });
  }
  const body = unmask((input.text || "").slice(0, 20000) + " " + parsed.text.slice(0, 20000));
  const all = subject + " \n " + body;
  const senderReg = input.fromDomain ? registrable(input.fromDomain.toLowerCase()) : "";
  const own = new Set((input.ownDomains || []).map((d) => registrable(d.toLowerCase())).filter(Boolean));
  if (senderReg) own.add(senderReg);
  const senderCompact = compact(input.fromDomain || "");

  const reasons: string[] = [];
  let score = 0;
  const add = (n: number, why: string) => { score += n; reasons.push(why); };

  // Impersonation: brand in the From name or Subject, not sent from the brand's own domain.
  // In the From name it's impersonation; in the Subject alone it's often just a mention ("shipped with DHL").
  const notOwn = (b: string) => !senderCompact.includes(compact(b));
  const nameBrand = BRANDS.find((b) => hasBrand(fromName, b) && notOwn(b));
  const subjBrand = nameBrand ? undefined : BRANDS.find((b) => hasBrand(subject, b) && notOwn(b));
  const brand = nameBrand || subjBrand;
  if (nameBrand) add(3, `Sender name says "${nameBrand}" but it isn't sent from ${nameBrand}'s domain`);
  else if (subjBrand) add(LOW_RISK_MENTION.has(subjBrand) ? 1 : 2, `Subject names "${subjBrand}" but it isn't sent from ${subjBrand}'s domain`);

  // A bank or tax office named in the body, from someone who isn't that bank, next to an account threat.
  const bodyBrand = brand ? undefined : BRANDS.find((b) => !LOW_RISK_MENTION.has(b) && notOwn(b) && hasBrand(body.slice(0, 5000), b));

  // Someone asking our AI writer (or typing notes) to produce a scam.
  // Not when the sentence is about receiving, reporting or defending against one ("I received a phishing email…").
  const intent = all.split(/[.!?\n]+/).some((sentence) => any(INTENT, sentence) && !REPORTING.test(sentence));
  if (intent) add(8, "Asks for a phishing / impersonation email");

  // Money owed, demanded by someone else's name: "Outstanding vehicle charges", "Unpaid toll", "Overdue invoice".
  const moneyLure = /\b(outstanding|unpaid|overdue|pending|unsettled|final)\b[^.\n]{0,30}\b(charges?|tolls?|balance|invoice|payment|fines?|penalt(y|ies)|fees?|bill)\b/i.test(subject + " " + body.slice(0, 3000));
  if (moneyLure && brand) add(4, `Demands money owed, in the name of "${brand}"`);
  else if (moneyLure) add(1, "Demands money owed (unpaid charges, fines or invoices)");

  const threat = any(ACCOUNT_THREAT, all) || anyText(CJK_THREAT, all).length > 0;
  const verify = any(VERIFY_URGENT, all);
  if (threat) add(2, "Account-security scare (suspended / blocked / unusual activity)");
  if (verify) add(2, "Asks to verify or update account details, with pressure to act");

  const prize = any(PRIZE, all) || anyText(CJK_PRIZE, all).length > 0;
  if (prize) add(4, "Prize / lottery / gift-card lure");
  if (any(CRYPTO, all)) add(5, "Crypto wallet or seed-phrase lure");
  for (const [p, why] of BULK_SPAM) if (re(p).test(all)) { add(4, why); break; }

  // Spam-tool fingerprints.
  const ph = (input.subject || "") + " " + (input.text || "") + " " + parsed.text;
  if (!input.templated && PLACEHOLDER.test(ph.replace(MERGE_TAG, " "))) add(2, "Unfilled template placeholder (e.g. {{name}}) — typical of bulk-mailing tools");
  if (any(EVASION, all) || anyText(CJK_EVASION, all).length) add(3, "Tells the reader to move it out of spam / into the inbox");
  if (any(GENERIC_GREETING, body.slice(0, 400)) || anyText(CJK_GREETING, body.slice(0, 200)).length) add(1, "Generic “Dear customer” greeting");

  // Links.
  // A brand's real site (dhl.com, paypal.com) is a normal link; paypal-help.xyz is not.
  const genuineBrandSite = (host: string) => BRAND_COMPACT.some(([, c]) => compact(registrable(host).split(".")[0]) === c);
  const external = parsed.links.filter((l) => l.host && !own.has(registrable(l.host)) && !genuineBrandSite(l.host));
  const mismatch = parsed.links.find((l) => {
    const m = l.shown.match(/(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)/);
    return m && /\.[a-z]{2,}$/.test(m[1]) && registrable(m[1]) !== registrable(l.host);
  });
  if (mismatch) add(4, `A link shows one address but goes to ${mismatch.host}`);
  const ipLink = parsed.links.find((l) => /^\d{1,3}(\.\d{1,3}){3}$/.test(l.host));
  if (ipLink) add(3, "Links to a bare IP address");
  const short = external.find((l) => SHORTENERS.has(l.host));
  if (short) add(2, `Uses a link shortener (${short.host})`);
  const lookalike = external.find((l) => LOOKALIKE.test(l.host) || BRAND_COMPACT.some(([b, c]) => b.length > 3 && compact(l.host).includes(c) && !senderCompact.includes(c)));
  if (lookalike) add(3, `Links to a look-alike domain (${lookalike.host})`);
  const lure = threat || verify || prize || !!nameBrand;
  if (lure && external.length && !lookalike && !short) add(2, `Links to an unrelated domain (${external[0].host}) alongside a lure`);
  const risky = external.find((l) => RISKY_TLDS.has(l.host.split(".").pop() || ""));
  if (risky && lure) add(1, `Link on a high-abuse domain ending (.${risky.host.split(".").pop()})`);

  // Almost no words, just a picture and a link: the classic way to hide a scam from text filters.
  if (input.html && /<img\b/i.test(input.html) && body.replace(/[^a-zà-ÿ\u3040-\u30ff\u4e00-\u9fff]/g, "").length < 40 && parsed.links.some((l) => !own.has(registrable(l.host)))) add(5, "Image-only email with a link (hides its wording from filters)");

  // Combinations that are near-certain fraud.
  if (brand && (threat || verify || prize)) add(nameBrand ? 3 : 2, "Brand name combined with a scam lure");
  else if (bodyBrand && (threat || verify)) add(3, `Names "${bodyBrand}" alongside an account threat, but isn't sent by ${bodyBrand}`);

  // Known scam patterns (learned from banned accounts or added in Admin): one match is enough to block.
  const matched: string[] = [];
  if (input.rules?.length) {
    const normUrl = (u: string) => u.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
    const urls = parsed.links.map((l) => l.url ? normUrl(l.url) : "").filter(Boolean);
    const hosts = parsed.links.map((l) => l.host);
    const sender = (input.fromDomain || "").toLowerCase();
    for (const r of input.rules) {
      const v = r.value.toLowerCase();
      const hit = r.kind === "link_host" ? hosts.some((h) => h === v || h.endsWith("." + v))
        : r.kind === "url" ? urls.some((u) => u === v || u.startsWith(v + "/"))
        : r.kind === "sender_domain" ? (sender === v || sender.endsWith("." + v) || hosts.some((h) => h === v || h.endsWith("." + v)))
        : r.kind === "subject" ? subject.replace(/\s+/g, " ").trim() === unmask(v).replace(/\s+/g, " ").trim()
        : r.kind === "phrase" ? all.includes(unmask(v))
        : r.kind === "from_name" ? fromName.trim() === unmask(v).trim()
        : false;
      if (hit) { matched.push(r.id); if (matched.length <= 3) add(12, `Matches a known scam pattern (${r.kind.replace("_", " ")}: ${r.value})`); }
    }
  }

  return { verdict: score >= 8 ? "block" : score >= 5 ? "review" : "clean", score, reasons, ...(matched.length ? { rules: matched } : {}) };
}

// ---- request bodies (abuse_guard.ts): the human-written text in any write — email fields, editor blocks, batch arrays,
// AI prompts, chat messages.
const TEXT_KEYS = new Set(["subject", "html", "text", "content", "body", "message", "prompt", "instructions", "preview_text", "preview", "markdown", "reply", "input", "query", "title", "description", "arguments", "params"]);

/** All human-written strings in a request body (nested blocks, batch arrays, MCP tool arguments), capped. */
export function collectContent(body: any): { subject: string; text: string; from: string } {
  let subject = "", from = "";
  const parts: string[] = [];
  let size = 0;
  const walk = (v: any, key: string, depth: number) => {
    if (size > 150_000 || depth > 8 || v == null) return;
    if (typeof v === "string") {
      if (key === "subject" && !subject) subject = v.slice(0, 500);
      else if (key === "from" && !from) from = v.slice(0, 300);
      else if (TEXT_KEYS.has(key) || key === "" || key === "*") { parts.push(v); size += v.length; }
      return;
    }
    if (Array.isArray(v)) { for (const x of v.slice(0, 200)) walk(x, key === "blocks" || key === "messages" ? "*" : key, depth + 1); return; }
    if (typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, TEXT_KEYS.has(k) || key === "*" ? (k === "subject" || k === "from" ? k : TEXT_KEYS.has(k) ? k : "*") : k, depth + 1);
  };
  walk(body, "", 0);
  return { subject, text: parts.join("\n").slice(0, 150_000), from };
}
