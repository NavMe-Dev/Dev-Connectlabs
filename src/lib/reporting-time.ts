// Isolate each ISO timestamp so its date and time stay in order inside RTL copy.
// Use this only for display; exports retain plain ISO values.
export function reportingTimestamp(value: string) {
  return `\u2066${new Date(value).toISOString()}\u2069`;
}
