#!/usr/bin/env bun

import { compile } from '../../packages/team-machine/src/compile'
import { mkdir } from 'node:fs/promises'
import { ACCESS_LEVELS } from '../features/tm/access/levels'
import { resolve } from 'node:path'
import { TEAM_MACHINE_CLOUD_COLUMNS } from '../features/tm/encryption/cloudManifestColumns'
import {
  RELEASED_APP_TABLES,
  TEAM_MACHINE_SQLITE_INDEXES,
  teamMachineZeroSchema,
} from '../features/tm/zeroSchema'
import {
  teamMachineZeroPublicationTables,
  teamMachineZeroSchemaFingerprint,
} from '../features/tm/zeroSchemaFingerprint'

type ZeroTable = {
  columns: Record<string, unknown>
  primaryKey: readonly string[]
  [key: string]: unknown
}

type SerializableZeroSchema = {
  schemaID?: string
  tables: Record<string, ZeroTable>
}

export const teamMachineZeroSchemaPath = resolve(
  import.meta.dirname,
  '../../src/sync/zero-schema.json',
)

export function serializeTeamMachineZeroSchema(): string {
  const sourceSchema = teamMachineZeroSchema as unknown as SerializableZeroSchema

  return `${JSON.stringify(
    {
      ...(sourceSchema.schemaID ? { schemaID: sourceSchema.schemaID } : {}),
      clientFingerprint: teamMachineZeroSchemaFingerprint,
      publicationTables: teamMachineZeroPublicationTables,
      cloudColumns: TEAM_MACHINE_CLOUD_COLUMNS,
      accessLevels: ACCESS_LEVELS,
      sqliteIndexes: TEAM_MACHINE_SQLITE_INDEXES,
      tables: { ...sourceSchema.tables, ...RELEASED_APP_TABLES },
    },
    null,
    2,
  )}\n`
}

if (import.meta.main) {
  const shipped = await compile([resolve(import.meta.dirname, '../../config')], { id: 'demo', label: 'demo' })
  await Bun.write(resolve(import.meta.dirname, '../features/tm/fixtureWidgets.json'),
    JSON.stringify(shipped.plugins.map(({ definition }) => ({ ...definition, scope: 'global' })), null, 2) + '\n')
  await mkdir(resolve(teamMachineZeroSchemaPath, '..'), { recursive: true })
  await Bun.write(teamMachineZeroSchemaPath, serializeTeamMachineZeroSchema())
}
