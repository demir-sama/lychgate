import type { Metadata } from "next";
import { PRIVACY_SECTIONS, PRIVACY_TITLE } from "@/lib/privacy-copy";

export const metadata: Metadata = {
  title: PRIVACY_TITLE,
  description: "What the Lychgate website and the Graveyard Lens send, keep and do not keep.",
};

const URL_RE = /(https:\/\/[^\s]+)/;

function linkify(text: string) {
  return text.split(URL_RE).map((part, i) => (i % 2 ? <a key={i} href={part}>{part}</a> : part));
}

export default function PrivacyPage() {
  return (
    <>
      <a className="skip" href="#main">
        Skip to the text
      </a>
      <main className="shell prose" id="main">
        <h1>{PRIVACY_TITLE}</h1>
        {PRIVACY_SECTIONS.map((s) => (
          <section key={s.heading}>
            <h2>{s.heading}</h2>
            {s.paragraphs.map((p) => (
              <p key={p}>{linkify(p)}</p>
            ))}
            {s.bullets ? (
              <ul>
                {s.bullets.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}
        <p>
          <a href="/">Back to the graveyard</a>
        </p>
      </main>
    </>
  );
}
