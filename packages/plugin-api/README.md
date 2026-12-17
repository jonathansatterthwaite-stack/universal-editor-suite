# @chimerikal/plugin-api

The types a Chimerikal plugin is written against: `PluginManifest` (its `plugin.json`), `PluginModule` (what its
code exports), `EditorType` and `EditorInstance` (an editor in an Area), and the services in `EditorContext` and
`PluginContext`. The only value is `API_VERSION`; a manifest's `apiVersion` must include it.

A plugin's code is one ES module with no imports at run time, so this package is used for types only:
`import type { PluginModule } from '@chimerikal/plugin-api'`. See `examples/sticky-note` in the repository for a
complete plugin, and docs/PLAN.md §6 for the contract.
