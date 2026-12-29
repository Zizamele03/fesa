import { buildSources, exactExcerpt, textKey, list } from './evidenceModel.js';
import { containsPhrase } from './truthLock.js';
export function collectKnownEntities(profile) {return new Set(buildSources(profile).filter(s=>s.atomic).map(s=>textKey(s.text)));}
export function buildTrustedTerms(context={}) {return new Set([context.company,context.jobTitle].filter(Boolean).map(textKey));}
export function extractKeyTerms(text,knownEntities=new Set()) {
  return [...knownEntities].filter(term=>containsPhrase(text,term));
}
// This intentionally no longer treats token overlap or trusted job words
// as permission to assert facts. A caller must supply a complete source line.
export function validateTextAgainstSource(text,sourceText) {
  const sources=Array.isArray(sourceText)?list(sourceText):[sourceText];
  const supported=sources.some(line=>exactExcerpt(text,line));
  return {supported,missing:supported?[]:[text]};
}
export function splitIntoSentences(text) {
  return String(text||'').trim().split(/(?<=[.!?])\s+/u).filter(Boolean);
}
