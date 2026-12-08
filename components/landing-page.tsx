import Link from "next/link"
import { Newsreader, Schibsted_Grotesk } from "next/font/google"

const grotesk = Schibsted_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"] })
const serif = Newsreader({ subsets: ["latin"], style: "italic", weight: "400" })

/**
 * What a signed-out visitor sees at /. Its colours are fixed rather than read
 * from the theme tokens: the page sells all three themes, so it must not take
 * on whichever one this browser last picked.
 */
export function LandingPage() {
  return (
    <div className={`${grotesk.className} bg-[#fbfaf7] text-[#121110]`}>
      <header className="mx-auto flex h-18 max-w-[1120px] items-center justify-between px-6 sm:px-8">
        <span className="text-[19px] font-extrabold tracking-[-0.02em]">Slate</span>
        <nav aria-label="Main" className="flex items-center gap-7 text-[15px]">
          <a href="#how" className="hidden hover:underline sm:inline">How it works</a>
          <a href="#focus" className="hidden hover:underline sm:inline">Focus</a>
          <a href="#reflect" className="hidden hover:underline sm:inline">Reflect</a>
          <Link href="/sign-in" className="hover:underline">Sign in</Link>
        </nav>
      </header>

      <section className="mx-auto max-w-[1120px] px-6 pt-24 pb-16 text-center sm:px-8">
        <h1 className="mx-auto max-w-[900px] text-[clamp(48px,8vw,104px)] leading-[0.98] font-extrabold tracking-[-0.045em]">
          Know what to do <Accent>next.</Accent>
        </h1>
        <p className="mx-auto mt-7 max-w-[600px] text-[21px] leading-normal text-[#55514b]">
          Slate turns everything on your mind into one clear next step. Write it down, decide what
          matters, then work on a single task at a time.
        </p>
        <div className="mt-10 flex flex-wrap items-center justify-center gap-7">
          <PrimaryLink />
          <a href="#how" className="text-base font-semibold hover:underline">See how it works ›</a>
        </div>
      </section>

      <section className="mx-auto max-w-[1120px] px-6 pb-36 sm:px-8">
        <div className="rounded-[22px] border border-[#e7e3dc] bg-white p-4 shadow-[0_40px_90px_-40px_rgba(40,30,20,0.25)] sm:p-6">
          <div className="flex gap-4 px-1.5 pb-4 text-[13px] text-[#8b867e]">
            <span className="font-semibold text-[#121110]">All</span>
            <span>Work</span>
            <span>Personal</span>
            <span>Content</span>
          </div>
          <div className="grid overflow-hidden rounded-[14px] border border-[#efebe4] sm:grid-cols-2">
            <Quadrant title="Do first" tone="urgent" className="sm:border-r sm:border-b">
              <Row date="Yesterday" late>Send the proposal to Priya</Row>
              <Row date="Today 5pm">Fix the login bug on Safari</Row>
              <Row date="Tomorrow">Pay the electricity bill</Row>
            </Quadrant>
            <Quadrant title="Schedule" className="sm:border-b">
              <Row date="Fri">Write the Q1 plan</Row>
              <Row>Start a morning gym routine</Row>
              <Row date="Jan 20">Plan the family trip</Row>
            </Quadrant>
            <Quadrant title="Delegate" className="sm:border-r">
              <Row date="Fri">Design the video thumbnails</Row>
              <Row>Book flights</Row>
            </Quadrant>
            <Quadrant title="Drop" tone="muted">
              <Row muted>Redesign the portfolio, again</Row>
            </Quadrant>
          </div>
        </div>
      </section>

      <section id="how" className="mx-auto max-w-[1120px] scroll-mt-8 px-6 pb-40 sm:px-8">
        <Heading>
          Three steps. <Accent>Every day.</Accent>
        </Heading>
        <div className="mt-16 grid gap-14 md:grid-cols-3">
          <Step n="01" title="Capture">
            Start typing anywhere and it&apos;s saved. Dates like &ldquo;call bank fri 3pm&rdquo; are
            understood. Nothing has to be organised yet.
          </Step>
          <Step n="02" title="Decide">
            Drag each task into urgent, important, someone else&apos;s, or gone. Clear the pile in
            minutes, not hours.
          </Step>
          <Step n="03" title="Focus">
            See one task, full screen. The rest wait out of sight until you&apos;re done with this
            one.
          </Step>
        </div>
      </section>

      <section id="focus" className="bg-black px-6 pt-36 pb-40 text-[#f5f5f5] sm:px-8">
        <div className="mx-auto max-w-[1120px] text-center">
          <p className="text-[17px] text-[#a3a3a3]">Focus</p>
          <h2 className="mx-auto mt-4 max-w-[820px] text-[clamp(40px,6vw,80px)] leading-none font-extrabold tracking-[-0.04em]">
            One task. <Accent className="text-[#d4d4d4]">The rest can wait.</Accent>
          </h2>
          <div className="mx-auto mt-24 max-w-[720px] rounded-[20px] border border-[#262626] px-6 py-16 sm:px-10">
            <p className="text-[13px] text-[#8a8a8a]">Next up · 2 of 3 steps done</p>
            <p className="mt-4 text-[clamp(28px,4vw,44px)] leading-[1.15] font-bold tracking-[-0.025em]">
              Fix the login bug on Safari
            </p>
            <p className="mt-7 text-[15px] text-[#a3a3a3]">Next step: patch the cookie flag</p>
            <p className="mt-11 text-[56px] font-light tracking-[-0.02em] text-[#e5e5e5] tabular-nums">
              24:18
            </p>
          </div>
          <p className="mx-auto mt-10 max-w-[520px] text-lg leading-relaxed text-[#a3a3a3]">
            The timer is there to help, never to judge. Type a thought and it goes to your inbox
            without pulling you out.
          </p>
        </div>
      </section>

      <section className="mx-auto grid max-w-[1120px] items-center gap-20 px-6 py-40 sm:px-8 md:grid-cols-2">
        <div>
          <Heading>
            Stuck is <Accent>information.</Accent>
          </Heading>
          <p className="mt-6 max-w-[460px] text-[19px] leading-relaxed text-[#55514b]">
            Tell Slate why a task stalled, and it hands you one concrete move: a smaller first step,
            a ten-minute start, or permission to drop it.
          </p>
        </div>
        <div className="rounded-[18px] border border-[#e7e3dc] bg-white p-7">
          <p className="text-xs text-[#8b867e]">Next step · Record the launch video</p>
          <p className="mt-2 text-xl font-bold tracking-[-0.01em]">Make the first step obvious</p>
          <p className="mt-2.5 text-[15px] leading-relaxed text-[#55514b]">
            Fuzzy tasks stall. Write the smallest action you could start in under a minute.
          </p>
          <div className="mt-5 rounded-[10px] border border-[#e7e3dc] p-3.5 text-[15px] text-[#2b2926]">
            Set up the mic and record one test take
          </div>
          <div className="mt-4 flex items-center justify-end gap-4 text-sm">
            <span className="text-[#8b867e]">Later</span>
            <span className="rounded-lg bg-[#121110] px-3.5 py-2 font-semibold text-[#fbfaf7]">
              Start 10 min now
            </span>
          </div>
        </div>
      </section>

      <section id="reflect" className="scroll-mt-8 bg-[#f2efe9] px-6 py-36 sm:px-8">
        <div className="mx-auto max-w-[1120px]">
          <Heading>
            See where the week <Accent>went.</Accent>
          </Heading>
          <p className="mt-6 max-w-[560px] text-[19px] leading-relaxed text-[#55514b]">
            Reflect shows what you finished, what slipped and why, so next week starts with one
            thing to change instead of a vague feeling.
          </p>
          <div className="mt-16 grid gap-5 md:grid-cols-3">
            <Tile label="Why things slipped">
              <p className="mt-3.5 text-xl font-semibold">Unclear next step</p>
              <p className="mt-1.5 text-sm text-[#55514b]">Write the first tiny step before you start.</p>
            </Tile>
            <Tile label="Keeps slipping">
              <p className="mt-3.5 text-[17px] font-semibold">Record the launch video</p>
              <p className="mt-1.5 text-sm text-[#c2410c]">Stuck 3 times</p>
            </Tile>
            <Tile label="Emails that keep you on track">
              <p className="mt-3.5 text-[17px] font-semibold">8am · 3pm · 9pm</p>
              <p className="mt-1.5 text-sm text-[#55514b]">
                Today&apos;s plan, a nudge to plan tomorrow, a moment to look back.
              </p>
            </Tile>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1120px] px-6 py-36 sm:px-8">
        <Heading>
          Easy on the eyes, <Accent>day or night.</Accent>
        </Heading>
        <div className="mt-14 grid gap-5 md:grid-cols-3">
          <Swatch className="border border-[#e7e3dc] bg-white text-[#121110]">Light</Swatch>
          <Swatch className="bg-[#1b1a18] text-[#f1ede6]">Warm dark</Swatch>
          <Swatch className="bg-black text-[#f5f5f5]">True black</Swatch>
        </div>
      </section>

      <section className="border-t border-[#e7e3dc] px-6 pt-36 pb-32 text-center sm:px-8">
        <h2 className="mx-auto max-w-[860px] text-[clamp(40px,6vw,84px)] leading-none font-extrabold tracking-[-0.045em]">
          Empty your head tonight. <Accent>Wake up with a plan.</Accent>
        </h2>
        <div className="mt-11">
          <PrimaryLink />
        </div>
      </section>

      <footer className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-3 border-t border-[#e7e3dc] px-6 pt-7 pb-10 text-sm text-[#8b867e] sm:px-8">
        <span className="font-extrabold text-[#121110]">Slate</span>
        <span>Plan. Focus. Reflect.</span>
      </footer>
    </div>
  )
}

function Accent({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <span className={`${serif.className} font-normal tracking-[-0.02em] ${className}`}>{children}</span>
}

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="max-w-[760px] text-[clamp(36px,5vw,62px)] leading-[1.02] font-extrabold tracking-[-0.035em]">
      {children}
    </h2>
  )
}

function PrimaryLink() {
  return (
    <Link
      href="/sign-up"
      className="inline-block rounded-lg bg-[#121110] px-5.5 py-3.5 text-base font-semibold text-[#fbfaf7] transition-colors hover:bg-[#2a2826]"
    >
      Start for free
    </Link>
  )
}

function Quadrant({
  title,
  tone,
  className = "",
  children,
}: {
  title: string
  tone?: "urgent" | "muted"
  className?: string
  children: React.ReactNode
}) {
  const color = tone === "urgent" ? "text-[#c2410c]" : tone === "muted" ? "text-[#8b867e]" : ""
  return (
    <div className={`border-[#efebe4] px-5.5 py-4.5 max-sm:border-b ${className}`}>
      <p className={`mb-1.5 text-[13px] font-bold ${color}`}>{title}</p>
      {children}
    </div>
  )
}

function Row({
  children,
  date,
  late,
  muted,
}: {
  children: React.ReactNode
  date?: string
  late?: boolean
  muted?: boolean
}) {
  return (
    <div className={`flex items-start gap-3 py-1.5 text-sm leading-normal ${muted ? "text-[#8b867e]" : "text-[#2b2926]"}`}>
      <span className="mt-[3px] size-[13px] shrink-0 rounded-full border-[1.5px] border-[#b5b0a8]" aria-hidden />
      <span>{children}</span>
      {date && (
        <span className={`ml-auto text-xs whitespace-nowrap ${late ? "text-[#c2410c]" : "text-[#8b867e]"}`}>
          {date}
        </span>
      )}
    </div>
  )
}

function Step({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[15px] font-semibold text-[#8b867e]">{n}</p>
      <h3 className="mt-2.5 mb-3 text-[30px] font-bold tracking-[-0.02em]">{title}</h3>
      <p className="text-[17px] leading-relaxed text-[#55514b]">{children}</p>
    </div>
  )
}

function Tile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-[#fbfaf7] p-7">
      <p className="text-sm text-[#8b867e]">{label}</p>
      {children}
    </div>
  )
}

function Swatch({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <div className={`flex h-[220px] items-end rounded-2xl p-6 ${className}`}>
      <p className="text-lg font-semibold">{children}</p>
    </div>
  )
}
