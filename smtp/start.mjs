// One process for both services: the SMTP relay (server.mjs) and IMAP access to inboxes (imap.mjs).
import "./server.mjs";
import "./imap.mjs";
