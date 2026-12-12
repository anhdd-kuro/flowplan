import { RuleTester } from "oxlint/plugins-dev"

import { stableLogMessageRule } from "../stable-log-message.ts"

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } })
const error = { messageId: "variableMessage" }

tester.run("anti-slop/stable-log-message", stableLogMessageRule, {
  valid: [
    "log.info({ userId }, 'sync started')",
    "log.warn({ event: `audit.${kind}` }, 'audit recorded')",
    "logger.error('job failed', { detail })",
    "context.logger.info(`plain template`, { id })",
    "this.jobLogger.debug('tick', { count: a + b })",
    "console.error(`failed ${id}`)",
    "log.child({ id }).info(`step ${n}`)",
    "store.info(`not a logger ${id}`)",
    "log.success(`done ${id}`)",
  ],
  invalid: [
    { name: "pino template message", code: "log.error({ id }, `failed ${id}`)", errors: [error] },
    { name: "plugin logger template", code: "context.logger.error(`email ${job} failed`, { detail })", errors: [error] },
    { name: "concatenation", code: "logger.warn('failed: ' + reason)", errors: [error] },
    { name: "member ending in Logger", code: "deps.syncLogger.info(`root ${id}`)", errors: [error] },
    { name: "log member", code: "this.log.fatal(`down ${name}`)", errors: [error] },
    { name: "trace level", code: "log.trace({}, 'a' + b)", errors: [error] },
  ],
})
