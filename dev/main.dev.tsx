import { defaultConnectors } from '../src/app/connectors'
import { mount } from '../src/app/mount'
import { bridgeConnector } from './bridge-connector'

mount([...defaultConnectors(), bridgeConnector])
