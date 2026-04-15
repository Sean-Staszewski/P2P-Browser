export type ReconnectState = "idle" | "reconnecting" | "failed";

export class ReconnectManager {
  private state: ReconnectState = "idle";

  get currentState(): ReconnectState {
    return this.state;
  }

  begin(): void {
    this.state = "reconnecting";
  }

  succeed(): void {
    this.state = "idle";
  }

  fail(): void {
    this.state = "failed";
  }
}
