export const SKILL_ALIASES = {
  'amazon web services': 'aws',
  'microsoft excel': 'excel',
  'ms excel': 'excel',
  'microsoft word': 'word',
  'ms word': 'word',
  'aws cloud': 'aws',


  'microsoft azure': 'azure',
  'azure cloud': 'azure',

  'google cloud platform': 'gcp',


  'javascript': 'javascript',
  'java script': 'javascript',
  'ecmascript': 'javascript',
  js: 'javascript',

  'node.js': 'node.js',
  nodejs: 'node.js',
  'node js': 'node.js',

  'react.js': 'react',
  reactjs: 'react',

  'next.js': 'next.js',
  nextjs: 'next.js',

  'vue.js': 'vue',
  vuejs: 'vue',

  'postgres': 'postgresql',
  postgresql: 'postgresql',

  'microsoft sql server': 'sql server',
  'ms sql server': 'sql server',
  mssql: 'sql server',

  'k8s': 'kubernetes',
  kubernetes: 'kubernetes',

  'docker container': 'docker',
  docker: 'docker',

  'terraform': 'terraform',


  'python': 'python',


  'golang': 'go',
  'go language': 'go',

  'typescript': 'typescript',


  'c sharp': 'c#',
  csharp: 'c#',

  'objective c': 'objective-c',
  objectivec: 'objective-c',

  'f sharp': 'f#',
  fsharp: 'f#',

  'rest api': 'rest api',
  'rest apis': 'rest api',
  restful: 'rest api',

  'graphql api': 'graphql',
  graphql: 'graphql',

  'continuous integration': 'ci',
  'continuous deployment': 'cd',
  'ci/cd': 'ci/cd',
  'cicd': 'ci/cd',
};

export const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'using',
  'experience',
  'development',
  'developer',
  'engineer',
  'engineering',
  'software',
  'application',
  'applications',
  'system',
  'systems',
  'working',
  'work',
  'role',
  'roles',
  'knowledge',
  'familiarity',
  'must',
  'have',
  'plus',
  'strong',
  'ability',
  'skills',
  'skill',
  'experience',
  'responsible',
  'responsibilities',
  'team',
  'environment',
  'agile',
  'understanding',
  'building',
  'build',
  'managing',
  'manage',
  'creating',
  'create',
  'designing',
  'design',
  'implement',
  'implementation',
  'required',
  'preferred',
  'nice',
]);

// Unicode-aware normalization with real word boundaries. Preserve programming
// language symbols, and do not collapse separated words into a new term.
export function normalizeTerm(value = '') {
  return String(value ?? '').normalize('NFKC').toLowerCase()
    .replace(/\bjava[\s-]+script\b/gu, 'javascript')
    .replace(/[^\p{L}\p{N}+#.]+/gu, ' ')
    .replace(/(^|\s)\.(?=\s|$)/g, ' ')
    .replace(/\.(?=\s|$)/g, '')
    .replace(/\s+/g, ' ').trim();
}

const aliasIndex = new Map(Object.entries(SKILL_ALIASES).map(([key, value]) => [
  normalizeTerm(key), normalizeTerm(value),
]));

export function canonicalizeSkill(value) {
  const normalized = normalizeTerm(value);
  return aliasIndex.get(normalized) || normalized;
}
