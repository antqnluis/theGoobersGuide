import { useId, type ReactNode } from 'react'
import { formatModifier } from '../../characters/characterSheetRules'
import type { CharacterSummary } from '../../characters/characterTypes'
import { PixelIcon, type PixelIconName } from '../../characters/PixelIcon'
import { muster, verdictCopy, watchPerception, watchRota, type Standout } from './partyMuster'
import { usePartySheets } from './usePartySheets'
import './party.css'

const whole = new Intl.NumberFormat()
const gold = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })

function listNames(names: readonly string[]) {
  if (names.length <= 2) return names.join(' & ')
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`
}

function Fact({
  icon,
  label,
  children,
  detail,
}: {
  icon: PixelIconName
  label: string
  children: ReactNode
  detail?: ReactNode
}) {
  return (
    <div className="party-muster__fact">
      <dt>
        <PixelIcon name={icon} />
        {label}
      </dt>
      <dd>
        <span className="party-muster__value">{children}</span>
        {detail && <span className="party-muster__detail">{detail}</span>}
      </dd>
    </div>
  )
}

function standoutFact(
  icon: PixelIconName,
  label: string,
  standout: Standout | null,
  value: (value: number) => string,
) {
  if (!standout) return null
  return (
    <Fact detail={listNames(standout.names)} icon={icon} label={label}>
      {value(standout.value)}
    </Fact>
  )
}

/** "12 / 30" on the page, "12 of 30" to a screen reader. */
function Of() {
  return (
    <>
      <span aria-hidden="true"> / </span>
      <span className="visually-hidden"> of </span>
    </>
  )
}

/** Sheets that failed to load, with a way to ask again. Never mistaken for private sheets. */
function FailedSheets({ count, onRetry }: { count: number; onRetry: () => void }) {
  if (count === 0) return null
  return (
    <div className="party-muster__note party-muster__note--alert" role="alert">
      <PixelIcon name="alert" />
      <p>
        {count === 1 ? 'One sheet' : `${count} sheets`} couldn&rsquo;t be read, so{' '}
        {count === 1 ? 'it is' : 'they are'} left out for now.
      </p>
      <button className="campaign-text-button" onClick={onRetry} type="button">
        Try again
      </button>
    </div>
  )
}

/**
 * Around the fire: the party at a glance. Who leads at what, the hit points and spell slots
 * they have left between them, and what the fire makes of it all. Built from the sheets this
 * member may read; private sheets are counted in the party but never in its numbers.
 */
export function PartyMuster({
  party,
  userId,
}: {
  party: readonly CharacterSummary[]
  userId: string
}) {
  const headingId = useId()
  const { entries, reading, failedCount, retry } = usePartySheets(party, userId)
  const summary = muster(entries)
  const hidden = summary.size - summary.readable - failedCount
  const hpRatio = summary.hitPoints?.max ? summary.hitPoints.current / summary.hitPoints.max : null
  const hurt = [
    summary.down ? `${summary.down} down` : null,
    summary.bloodied ? `${summary.bloodied} bloodied` : null,
  ].filter(Boolean)

  return (
    <section aria-labelledby={headingId} className="party-muster">
      <h3 id={headingId}>Around the fire</h3>
      <p
        className="party-muster__verdict"
        data-verdict={reading ? 'reading' : summary.verdict}
        role="status"
      >
        <PixelIcon name="flame" />
        <span>{reading ? 'Reading the party’s sheets…' : verdictCopy[summary.verdict]}</span>
      </p>

      <dl className="party-muster__facts">
        <Fact
          detail={`${whole.format(summary.size)} ${summary.size === 1 ? 'adventurer' : 'adventurers'}`}
          icon="star"
          label="Average level"
        >
          {summary.averageLevel}
        </Fact>
        {summary.hitPoints && (
          <Fact
            detail={hurt.length ? hurt.join(', ') : 'No one bloodied'}
            icon="heart"
            label="Hit points"
          >
            <span>
              {whole.format(summary.hitPoints.current)}
              <Of />
              {whole.format(summary.hitPoints.max)}
            </span>
            {hpRatio !== null && (
              <span aria-hidden="true" className="party-muster__meter">
                <span style={{ width: `${Math.min(1, hpRatio) * 100}%` }} />
              </span>
            )}
          </Fact>
        )}
        {summary.slots && (
          <Fact detail="left between the casters" icon="gem" label="Spell slots">
            <span>
              {whole.format(summary.slots.left)}
              <Of />
              {whole.format(summary.slots.max)}
            </span>
          </Fact>
        )}
        {standoutFact('eye', 'Keenest eyes', summary.keenest, (value) => `${value} passive`)}
        {standoutFact('boot', 'Quickest', summary.quickest, (value) => formatModifier(value))}
        {standoutFact('shield', 'Sturdiest', summary.sturdiest, (value) => `AC ${value}`)}
        {summary.readable > 0 && (
          <Fact detail="in every purse together" icon="coin" label="Coin on hand">
            {gold.format(summary.coin)} gp
          </Fact>
        )}
      </dl>

      <FailedSheets count={failedCount} onRetry={retry} />
      {hidden > 0 && (
        <p className="party-muster__note">
          <PixelIcon name="lock" />
          <span>
            {hidden === summary.size
              ? 'Every sheet in the party is private, so only levels are counted.'
              : `${hidden} ${hidden === 1 ? 'sheet is' : 'sheets are'} private and left out of these numbers.`}
          </span>
        </p>
      )}
    </section>
  )
}

/**
 * A suggested night-watch rota: the sharpest eyes dealt across the watches so none is left
 * blind, and anyone at 0 hit points left to rest. Worked out from the sheets each time, never
 * saved; it waits for the sheets so it doesn't reshuffle as they arrive.
 */
export function PartyWatch({
  party,
  userId,
}: {
  party: readonly CharacterSummary[]
  userId: string
}) {
  const headingId = useId()
  const { entries, reading } = usePartySheets(party, userId)
  if (party.length === 0) return null
  const { watches, resting } = watchRota(entries)

  let lede: string
  if (reading) lede = 'Working out the watches…'
  else if (watches.length === 0) lede = 'No one is fit to stand watch tonight. Keep the fire high.'
  else if (watches.length === 1 && watches[0].keepers.length === 1) {
    lede = 'With only one able to stand, they keep watch alone.'
  } else lede = 'A suggested rota, spreading the sharpest eyes through the night.'

  return (
    <section aria-labelledby={headingId} className="party-watch">
      <h3 id={headingId}>Night watch</h3>
      <p className="party-watch__lede">{lede}</p>
      {!reading && watches.length > 0 && (
        <ol className="party-watch__list">
          {watches.map((watch) => {
            const best = watchPerception(watch)
            return (
              <li key={watch.name}>
                <span className="party-watch__name">{watch.name}</span>
                <span className="party-watch__keepers">
                  {listNames(watch.keepers.map((keeper) => keeper.name))}
                </span>
                <span className="party-watch__sight">
                  <PixelIcon name="eye" />
                  {best === null ? (
                    'Perception unknown'
                  ) : (
                    <>
                      <span className="visually-hidden">Best passive </span>
                      <span aria-hidden="true">Sight </span>
                      <span className="visually-hidden">Perception </span>
                      {best}
                    </>
                  )}
                </span>
              </li>
            )
          })}
        </ol>
      )}
      {!reading && resting.length > 0 && (
        <p className="party-muster__note">
          <PixelIcon name="tent" />
          <span>
            {listNames(resting.map((keeper) => keeper.name))} {resting.length === 1 ? 'is' : 'are'}{' '}
            down and {resting.length === 1 ? 'rests' : 'rest'} tonight.
          </span>
        </p>
      )}
    </section>
  )
}
