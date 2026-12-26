// Shared by tests that must look at source text (red lines such as "no formulas in the UI").
// Behaviour belongs in the browser tests; keep these to rules that cannot be observed from outside.

export const strip = source => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

// A formatter may wrap lines anywhere. Undo the wrapping so a check never depends on layout.
export const flat = source =>
  source
    .replace(/\s+/g, " ")
    .replace(/([(\[]) /g, "$1")
    .replace(/,? ([)\]])/g, "$1")
    .replace(/, }/g, " }")
    .replace(/\((\w+)\) =>/g, "$1 =>");
