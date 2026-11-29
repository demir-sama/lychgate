# Lychgate Graveyard Lens: privacy

Only the link addresses on this page are sent to Lychgate. Not the page address, title, text or cookies.

- The Lens sends only the web addresses of the links on the page you click it on, after you click. It sends nothing before a click.
- It does not send the page address, title, text, cookies or your identity. The request carries no cookies and no referrer.
- The Lychgate server fetches the linked pages itself, so the linked sites see Lychgate's server and not your browser.
- Lychgate does not store the addresses. For rate limiting it keeps only a keyed hash of the requester's IP (an HMAC, not the IP).
- The Lens keeps answers for 10 minutes in session storage, and one "show living" preference in local storage.
- It has no analytics, no remote code and no account.
- The hosting platform's own logs are outside Lychgate's code and may exist.
