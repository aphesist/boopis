export class NeedsConfirmation extends Error {
  constructor(message: string) { super(message); this.name = 'NeedsConfirmation'; }
}
