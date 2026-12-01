import React from "react"

/**
 * Renders `backtick` spans as highlighted inline code, the way Notion does.
 * The stored text is untouched — the backticks only disappear on display.
 * `soft` mutes the code colour for dense lists, where red tags shout.
 */
/** When true, #tags are left out of the text (a tag filter is already showing them). */
export const HideTagsContext = React.createContext(false)

const TAG_SPLIT = /((?:^|(?<=\s))#[\p{L}\p{N}_-]+)/gu

/** Plain text with #tags faded, or dropped when a tag filter is on. */
function TaggedText({ text }: { text: string }) {
  const hide = React.useContext(HideTagsContext)
  return (
    <>
      {text.split(TAG_SPLIT).map((part, i) =>
        i % 2 === 1 ? (
          hide ? null : (
            <span key={i} className="font-normal text-muted-foreground/50">
              {part}
            </span>
          )
        ) : (
          <React.Fragment key={i}>
            {hide ? part.replace(/\s{2,}/g, " ") : part}
          </React.Fragment>
        )
      )}
    </>
  )
}

export function InlineText({
  text,
  tone = "accent",
}: {
  text: string
  tone?: "accent" | "soft"
}) {
  return (
    <>
      {text.split(/(`[^`\n]+`)/g).map((part, i) =>
        part.length > 2 && part.startsWith("`") && part.endsWith("`") ? (
          <code
            key={i}
            className={`rounded-[0.3em] bg-muted px-[0.35em] py-[0.1em] font-mono text-[0.88em] font-normal ${
              tone === "soft" ? "text-muted-foreground" : "text-q-do-first"
            }`}
          >
            {part.slice(1, -1)}
          </code>
        ) : (
          <TaggedText key={i} text={part} />
        )
      )}
    </>
  )
}
