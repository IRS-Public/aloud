// The package entry for `import ... from "@onequbitaway/aloud"`: the shared
// Section 508 evidence -> OpenACR engine (src/acr), the part other tools
// build on. The screen-reader drivers and the rule catalog have their own
// entries, so importing the engine never loads them:
//
//   "@onequbitaway/aloud"                    this file (the OpenACR engine)
//   "@onequbitaway/aloud/acr"                the same engine, by name
//   "@onequbitaway/aloud/rules"              src/rules/catalog.mjs
//   "@onequbitaway/aloud/web/nvda"           src/web/nvda.mjs
//   "@onequbitaway/aloud/web/voiceover"      src/web/voiceover.mjs
//   "@onequbitaway/aloud/web/dependencies"   src/web/dependencies.mjs
//   "@onequbitaway/aloud/findings.schema.json"
//   "@onequbitaway/aloud/src/...", "/bin/...", "/examples/*.json"
//                                          any shipped file path, as before 0.2.0
//
// Library only: importing it reads the findings schema and nothing else.

export * from "./acr/index.mjs";
