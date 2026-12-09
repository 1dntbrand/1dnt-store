/**
 * A required environment variable is missing or unusable. The message and
 * `setting` name the variable only, never its value, so the worker can
 * record "config:<NAME>" for a job and the developer sees what to set
 * without reading the logs.
 */
export class SettingError extends Error {
  constructor(
    readonly setting: string,
    problem: "is not set" | "is not a valid URL" = "is not set",
  ) {
    super(`${setting} ${problem}`);
    this.name = "SettingError";
  }
}
