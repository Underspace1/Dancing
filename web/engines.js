// Moteurs de jeu dessinés par Dancing! (danser ne rend que le standard) : mania / Quaver, taiko, catch.
// Même interface pour l'aperçu et l'export : Timeline, draw, intro, results, tosu.
import { ManiaTimeline, drawMania, drawManiaIntro, drawManiaResults, maniaTosu, maniaDefaults } from './mania.js';
import { RulesetTimeline, drawRuleset, drawRulesetIntro, drawRulesetResults, rulesetTosu, rulesetDefaults, isRuleset, RULESET_NAME } from './rulesets.js';

const MANIA = { Timeline: ManiaTimeline, draw: drawMania, intro: drawManiaIntro, results: drawManiaResults, tosu: maniaTosu, defaults: maniaDefaults, cfgKey: 'mania' };
const RULESET = { Timeline: RulesetTimeline, draw: drawRuleset, intro: drawRulesetIntro, results: drawRulesetResults, tosu: rulesetTosu, defaults: rulesetDefaults, cfgKey: 'ruleset' };
export const engineFor = M => isRuleset(M) ? RULESET : MANIA;
export const gameLabel = M => isRuleset(M) ? RULESET_NAME[M.meta.ruleset] : M?.meta?.game === 'quaver' ? 'Quaver' : 'osu!mania';
