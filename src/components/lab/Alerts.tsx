"use client";

import { useState } from "react";
import { TelegramLogoIcon } from "@phosphor-icons/react/dist/csr/TelegramLogo";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { TELEGRAM_CHANNEL, TELEGRAM_URL, buyPost, latestBuy } from "@/lib/lab/alerts";
import { useLab } from "./context";
import { SidePanel } from "./ui";

/**
 * Setting up Telegram alerts for a strategy: join the Lab's channel, where
 * every strategy's trades are posted under its name. No account or wallet.
 */
export function AlertsPanel({
  open,
  bookId,
  onClose,
}: {
  open: boolean;
  bookId: string | null;
  onClose: () => void;
}) {
  const { books, positions, live } = useLab();
  const book = books.find((b) => b.id === bookId) ?? null;
  const [copied, setCopied] = useState(false);
  const latest = book ? latestBuy(positions, book.id) : null;
  const post = book && latest ? buyPost(book.name, latest) : null;
  const copy = () =>
    navigator.clipboard?.writeText(TELEGRAM_URL).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      icon={TelegramLogoIcon}
      title="Telegram alerts"
      sub={book ? `Get ${book.name}’s trades the moment they happen.` : undefined}
      footer={
        <div className="lt-alert-foot">
          <a className="lt-button primary" href={TELEGRAM_URL} target="_blank" rel="noreferrer">
            <TelegramLogoIcon size={17} weight="fill" aria-hidden /> Open @{TELEGRAM_CHANNEL}
          </a>
          <button type="button" className="lt-button" onClick={copy}>
            {copied ? <CheckIcon size={16} weight="bold" aria-hidden /> : <CopyIcon size={16} aria-hidden />}
            {copied ? "Copied" : "Copy link"}
          </button>
        </div>
      }
    >
      <div className="lt-alert">
        <ol className="lt-alert-steps">
          <li>
            <span aria-hidden>1</span>
            <p>
              Open <strong>@{TELEGRAM_CHANNEL}</strong> in Telegram.
            </p>
          </li>
          <li>
            <span aria-hidden>2</span>
            <p>
              Tap <strong>Join</strong> and keep notifications on.
            </p>
          </li>
          {book && (
            <li>
              <span aria-hidden>3</span>
              <p>
                Posts that start with <strong>{book.name}</strong> are this strategy’s.
              </p>
            </li>
          )}
        </ol>

        {post && (
          <figure className="lt-tg-post">
            <figcaption>What a buy looks like</figcaption>
            <div className="lt-tg-chat">
              <p className="lt-tg-bubble">
                <strong className="lt-tg-channel">Long-Tail Lab</strong>
                {post.lead} <b>{post.book}</b> {post.text}
              </p>
            </div>
          </figure>
        )}

        <p className="lt-alert-fine">
          One channel covers every strategy: buys, sells, daily loss brakes and each day’s proof.
          {!live && " It posts the live strategies, not this sample."}
        </p>
      </div>
    </SidePanel>
  );
}
