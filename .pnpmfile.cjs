// Allow electron's postinstall script (downloads Electron binary)
// See: https://pnpm.io/pnpmfile

function readPackage(pkg, context) {
  return pkg;
}

module.exports = {
  hooks: {
    readPackage,
  },
};
