import { registerLoaderClient } from 'one'
import { Image, ImageGallery, Machine, Session, Task } from './items'
import { Grid, List, MultiSelect, MultiSelectGrid, Option, SingleChoice, YesNo } from './pickers'
import { Bar, Chart, Diff, Edge, Flow, Metric, MetricGrid, Node, Series } from './visuals'
import { EditorialShapes } from './EditorialShapes'
import { Widget } from './widgetBlocks'
import { Secret } from '../secrets/SecretCards'
import type { ShareMarkdownComponentName } from './types'
import type { ComponentType } from 'react'

export const SHARE_MARKDOWN_COMPONENTS: Readonly<
  Record<ShareMarkdownComponentName, ComponentType<any>>
> = Object.freeze({
  SingleChoice,
  YesNo,
  MultiSelect,
  MultiSelectGrid,
  Option,
  List,
  Grid,
  Task,
  Session,
  Machine,
  Secret,
  ImageGallery,
  Image,
  Chart,
  Bar,
  Series,
  Flow,
  Node,
  Edge,
  MetricGrid,
  Metric,
  Diff,
  EditorialShapes,
  Widget,
})

let registered = false

export function ensureShareMarkdownClientsRegistered() {
  if (registered) return
  registered = true
  for (const [name, Component] of Object.entries(SHARE_MARKDOWN_COMPONENTS)) {
    registerLoaderClient(`tm-share#${name}`, Component)
  }
}

ensureShareMarkdownClientsRegistered()
