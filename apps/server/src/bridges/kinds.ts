/**
 * Bridge kinds of the modules (SDK 0.34.0, docs/features/PROJECT_BRIDGES.md → Module kinds): a module that is on
 * offers more things to share through a bridge (Platform: a dashboard; Field: a form template's released records)
 * by listing them in `ServerModule.bridgeKinds`. The core keeps the bridge itself (who may make it, revoking,
 * audit, the maker still administering the source); the module serves the reading routes under
 * `/projects/:pid/bridges/:bid/…` and opens the bridge with `openBridge` (bridges/routes.ts), which checks all of
 * that and hands it the maker's access to the source project.
 */
import type { BridgeOptionChoiceDto, BridgeOptions } from "@sitekeep/shared";
import type { Db } from "../db/index.js";
import type { ProjectAccess } from "../core/security/access.js";

/** A multiple-choice option of a kind ("statuses": which form records cross). */
export interface BridgeKindOption {
  key: string;
  /** The option's name in `lang`. */
  label(lang: string): string;
  /** The values that may be chosen, with their names in `lang`. */
  choices(lang: string): BridgeOptionChoiceDto[];
  /** Chosen when the request leaves the option out (at least one value). */
  default: string[];
}

export interface BridgeKindContext {
  db: Db;
  /** The administrator of the source project making the bridge (or listing what may be shared). */
  access: ProjectAccess;
  lang: string;
}

/** A bridge as a module kind sees it when describing it. */
export interface BridgeKindRecord {
  sourceProjectId: string;
  sourceId: string;
  options: BridgeOptions;
}

export interface BridgeKindProvider {
  /** "<module>.<thing>": "platform.dashboard", "field.forms". */
  kind: string;
  /** The kind's name in `lang` ("Dashboard"). */
  label(lang: string): string;
  options?: BridgeKindOption[];
  /**
   * What `access` (an administrator of the source project) may share of this kind: id and name. A bridge can only
   * be made for one of these ids.
   */
  sources(ctx: BridgeKindContext): Promise<{ id: string; label: string }[]>;
  /** The name of a shared record for the lists ("Monthly progress"), or null when it is gone. */
  describe(db: Db, bridge: BridgeKindRecord, lang: string): Promise<string | null>;
}

let source: () => BridgeKindProvider[] = () => [];

/** app/modules.ts: the kinds of the modules that are on, read on every request. */
export function setBridgeKindSource(fn: () => BridgeKindProvider[]): void {
  source = fn;
}

/** Module kinds that are on now. */
export function bridgeKinds(): BridgeKindProvider[] {
  return source();
}

export function bridgeKind(kind: string): BridgeKindProvider | undefined {
  return source().find((k) => k.kind === kind);
}
