// scripts/sync-version.mjs
//
// Syncs the SemVer version from `VERSION` into package.json,
// src-tauri/tauri.conf.json and src-tauri/Cargo.toml.

import fs from 'node:fs'
import path from 'node:path'

var rootDir = process.cwd()
var versionFile = fs.readFileSync(path.join(rootDir, 'VERSION'), 'utf8')
var match = versionFile.match(/VERSION="([^"]+)"/)

if (!match) {
  throw new Error('Could not parse VERSION from VERSION file')
}

var rawVersion = match[1].trim()
var parts = rawVersion.split('.')

while (parts.length < 3) {
  parts.push('0')
}

var semver = parts.slice(0, 3).join('.')

var pkgPath = path.join(rootDir, 'package.json')
var pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
pkg.version = semver
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n')

var tauriConfPath = path.join(rootDir, 'src-tauri', 'tauri.conf.json')
if (fs.existsSync(tauriConfPath)) {
  var tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'))
  tauriConf.version = semver
  fs.writeFileSync(tauriConfPath, JSON.stringify(tauriConf, null, 2) + '\n')
}

var cargoPath = path.join(rootDir, 'src-tauri', 'Cargo.toml')
if (fs.existsSync(cargoPath)) {
  var cargo = fs.readFileSync(cargoPath, 'utf8')
  cargo = cargo.replace(/^version\s*=\s*"[^"]*"/m, 'version = "' + semver + '"')
  fs.writeFileSync(cargoPath, cargo)
}

console.info('[sync-version] synced version to ' + semver)
