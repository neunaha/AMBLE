/**
 * PluginRegistry — extension point for verification, template, and graph plugins.
 * Only VerificationPlugin is implemented in Phase 3, but the interface exists now.
 */

export type PluginType = "verification" | "template" | "graph-extension";

export interface Plugin {
  readonly name: string;
  readonly type: PluginType;
  readonly version: string;
  readonly description?: string;
}

export interface PluginRegistry {
  register(plugin: Plugin): void;
  getPlugins(type?: PluginType): readonly Plugin[];
  getPlugin(name: string): Plugin | undefined;
  hasPlugin(name: string): boolean;
}
