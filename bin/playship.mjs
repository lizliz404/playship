#!/usr/bin/env node
import { main } from '../packages/cli/playship.mjs';

process.exitCode = main(process.argv.slice(2));
