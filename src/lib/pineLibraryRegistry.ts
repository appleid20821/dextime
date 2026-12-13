import type { PineLibraryRecord } from '../types/access';

export interface ParsedPineFunctionDef {
  name: string;
  params: { name: string; defaultExpr?: string }[];
  bodyLines: string[];
  isExported: boolean;
}

export interface RuntimePineLibrary {
  id: string;
  importPath: string;
  name: string;
  code: string;
  enabled: boolean;
  functions: Map<string, ParsedPineFunctionDef>;
}

const runtimeLibraries = new Map<string, RuntimePineLibrary>();

/**
 * Normalizes an import path like "TradingView/ta/8" and also indexes
 * its versionless prefix ("TradingView/ta") as a fallback resolver.
 */
function normalizeImportPath(raw: string): string {
  return raw.trim().replace(/^["']|["']$/g, '').replace(/\s+/g, '');
}

function stripPineLineComment(line: string): string {
  let inStr: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inStr) {
      if (ch === inStr) inStr = null;
    } else {
      if (ch === '"' || ch === "'") inStr = ch;
      else if (ch === '/' && line[i + 1] === '/') return line.slice(0, i);
    }
  }
  return line;
}

function splitParamList(raw: string): { name: string; defaultExpr?: string }[] {
  if (!raw.trim()) return [];
  const params: { name: string; defaultExpr?: string }[] = [];
  let depth = 0;
  let inStr: string | null = null;
  let cur = '';
  const parts: string[] = [];

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inStr) {
      cur += ch;
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = ch;
      cur += ch;
      continue;
    }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());

  for (const part of parts) {
    // Handle optional type qualifiers & default values, e.g. "series float src = close" or "simple int len = 14"
    const eqIdx = part.indexOf('=');
    const leftSide = (eqIdx >= 0 ? part.slice(0, eqIdx) : part).trim();
    const defaultExpr = eqIdx >= 0 ? part.slice(eqIdx + 1).trim() : undefined;
    const tokens = leftSide.split(/\s+/).filter(Boolean);
    const paramName = tokens[tokens.length - 1];
    if (paramName && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(paramName)) {
      params.push({ name: paramName, defaultExpr });
    }
  }

  return params;
}

/**
 * Extracts Pine Script user-defined or exported functions from source code.
 * Supports both single-line `fn(a, b) => expr` and multi-line indented bodies.
 */
export function extractPineFunctions(
  code: string,
  onlyExported = false
): { functions: Map<string, ParsedPineFunctionDef>; remainingLines: string[] } {
  const functions = new Map<string, ParsedPineFunctionDef>();
  const rawLines = code.split(/\r?\n/);
  const remainingLines: string[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const noComment = stripPineLineComment(line);
    const trimmed = noComment.trim();
    const baseIndent = noComment.length - noComment.trimStart().length;

    const fnHeader = trimmed.match(
      /^(export\s+)?([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]*)\)\s*=>\s*(.*)$/
    );

    if (fnHeader && baseIndent === 0) {
      const isExported = Boolean(fnHeader[1]);
      const fnName = fnHeader[2];
      const params = splitParamList(fnHeader[3]);
      const inlineBody = fnHeader[4].trim();
      const bodyLines: string[] = [];

      if (inlineBody) {
        bodyLines.push(inlineBody);
      } else {
        while (i + 1 < rawLines.length) {
          const nextRaw = rawLines[i + 1];
          const nextNoComment = stripPineLineComment(nextRaw);
          if (!nextNoComment.trim()) {
            i++;
            continue;
          }
          const nextIndent = nextNoComment.length - nextNoComment.trimStart().length;
          if (nextIndent > baseIndent) {
            bodyLines.push(nextNoComment.trim());
            i++;
          } else {
            break;
          }
        }
      }

      if (!onlyExported || isExported) {
        functions.set(fnName, {
          name: fnName,
          params,
          bodyLines,
          isExported,
        });
      }
      continue;
    }

    remainingLines.push(line);
  }

  return { functions, remainingLines };
}

export function listExportedFunctionNames(code: string): string[] {
  const { functions } = extractPineFunctions(code, false);
  const exported: string[] = [];
  for (const fn of functions.values()) {
    if (fn.isExported) exported.push(fn.name);
  }
  if (exported.length > 0) return exported;
  return Array.from(functions.keys());
}

export function setRuntimePineLibraries(libraries: PineLibraryRecord[]): void {
  runtimeLibraries.clear();
  for (const lib of libraries) {
    if (!lib || !lib.importPath || !lib.enabled) continue;
    const key = normalizeImportPath(lib.importPath);
    const { functions } = extractPineFunctions(lib.code || '', false);
    const entry: RuntimePineLibrary = {
      id: lib.id,
      importPath: key,
      name: lib.name,
      code: lib.code,
      enabled: lib.enabled,
      functions,
    };
    runtimeLibraries.set(key.toLowerCase(), entry);

    // Also register fallback without trailing /version (e.g. "TradingView/ta")
    const parts = key.split('/');
    if (parts.length >= 3 && /^\d+$/.test(parts[parts.length - 1])) {
      const versionless = parts.slice(0, -1).join('/').toLowerCase();
      if (!runtimeLibraries.has(versionless)) {
        runtimeLibraries.set(versionless, entry);
      }
    }
  }
}

export function resolveRuntimePineLibrary(importPath: string): RuntimePineLibrary | null {
  const key = normalizeImportPath(importPath).toLowerCase();
  const exact = runtimeLibraries.get(key);
  if (exact) return exact;
  const parts = key.split('/');
  if (parts.length >= 3 && /^\d+$/.test(parts[parts.length - 1])) {
    const versionless = parts.slice(0, -1).join('/');
    return runtimeLibraries.get(versionless) ?? null;
  }
  return null;
}

export function getRegisteredPineLibraryCount(): number {
  const unique = new Set<string>();
  for (const lib of runtimeLibraries.values()) {
    unique.add(lib.id);
  }
  return unique.size;
}
