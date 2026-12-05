# Consent and content rules by region

A practical summary for building features, not legal advice. Rules change and depend on the business; point the user to
their counsel for decisions. Transactional email (account, security, receipts, replies) is generally outside these
consent rules everywhere, as long as it doesn't carry marketing.

| Region / law | Consent for marketing | Must include | Unsubscribe | Notes |
| --- | --- | --- | --- | --- |
| EU: GDPR + ePrivacy | Opt-in: freely given, specific, informed, unambiguous; unticked boxes | Sender identity, a way to object | Easy, free, any time | Soft opt-in for existing customers about similar products in many member states; keep proof of consent |
| UK: UK GDPR + PECR | Opt-in; soft opt-in for existing customers (similar products, could opt out at collection and every time) | Sender identity, valid address to opt out | Simple, free | ICO enforces; B2B to corporate addresses has lighter rules but opt-out still required |
| US: CAN-SPAM | Not required (opt-out regime) | Honest From/subject, identify as an ad when it is, a **valid physical postal address** | Working opt-out, honoured within 10 business days, no fee or login | Applies to B2B too; state laws may add rules |
| Canada: CASL | Express consent, or implied (existing business relationship: 2 years after a purchase; 6 months after an enquiry) | Sender name, mailing address, and phone/email/web contact | Working unsubscribe, honoured within 10 business days | Keep proof of consent; strict penalties |
| Australia: Spam Act | Consent (express or inferred) | Accurate sender identification | Functional unsubscribe, honoured within 5 business days | |
| Brazil: LGPD | Legal basis (consent or legitimate interest, with care) | Sender identity | Easy opt-out | |
| India: DPDP Act | Consent for processing personal data | — | Withdraw as easily as given | Newer law; check current rules |
| Nigeria: NDPA | Lawful basis, typically consent for marketing | Sender identity | Easy opt-out | Nigeria Data Protection Commission enforces |
| South Africa: POPIA | Opt-in for new prospects (one request allowed); existing customers for similar products | Sender identity and opt-out details | Every message | |

## What to build

- **Sign-up:** an unticked, specific checkbox ("Send me product news and tips"). Store `consent_source`,
  `consent_at`, and the wording version as contact properties.
- **Double opt-in** for newsletter forms: confirmation email; add to the segment only after the click.
- **Preference centre:** topics people can leave individually, plus "unsubscribe from all marketing". Delivrie's
  unsubscribe page supports both.
- **Footer** on marketing email: company name, postal address, why they're receiving it, unsubscribe link.
- **Suppression first:** never import or re-add someone who unsubscribed or complained.
- **Data rights:** export and delete a person's data on request, including the Delivrie contact.

## Review checklist (per email)

1. Transactional or marketing? If mixed, split it.
2. Marketing: what's the consent basis for each recipient, and where is it recorded?
3. Honest From name and address; subject matches the content.
4. Postal address and unsubscribe present (marketing).
5. Unsubscribe works in one click without login and is honoured everywhere.
6. Only the personal data the email needs; nothing sensitive.
7. Sent from an authenticated domain (SPF, DKIM, DMARC).
8. Frequency is what people signed up for.
