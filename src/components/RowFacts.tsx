export interface RowFact {
  label: string
  value: string
}

/** Everything a list row holds, heading by heading. Shown only on a narrow screen (see .row-facts), where the card itself shows just a few columns. */
export function RowFacts({ facts }: { facts: RowFact[] }) {
  if (facts.length === 0) return null
  return (
    <dl className="row-facts">
      {facts.map((f) => (
        <div key={f.label} style={{ display: 'contents' }}>
          <dt>{f.label}</dt>
          <dd>{f.value}</dd>
        </div>
      ))}
    </dl>
  )
}
