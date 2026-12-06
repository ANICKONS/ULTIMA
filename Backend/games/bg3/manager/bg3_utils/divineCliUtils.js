const { execFile } = require('child_process');
const util = require('util');
const execFileAsync = util.promisify(execFile);

class DivineCliUtils {
  constructor(divineExePath) {
    this.divineExe = divineExePath;
    this.toolsDir = require('path').dirname(divineExePath);
  }

  async runCommand(args, { maxBuffer = 10 * 1024 * 1024 } = {}) {
    const options = {
      cwd: this.toolsDir,
      windowsHide: true,
      maxBuffer,
    };
    try {
      return await execFileAsync(this.divineExe, args, options);
    } catch (error) {
      const errorMessage = error.message || '';
      const errorStderr = error.stderr || '';

      // Detect .NET runtime missing error
      const isDotNetError =
        errorMessage.includes('.NET') ||
        errorMessage.includes('dotnet') ||
        errorStderr.includes('.NET') ||
        errorStderr.includes('You must install .NET') ||
        errorStderr.includes('Failed to resolve hostfxr.dll') ||
        errorStderr.includes('app-launch-failed');

      if (isDotNetError) {
        error.code = 'DOTNET_RUNTIME_MISSING';
        error.isDotNetError = true;
      }

      error.message = `${error.message}\nSTDOUT: ${error.stdout || ''}\nSTDERR: ${error.stderr || ''}`;
      throw error;
    }
  }

  async extractPackage(pakPath, modWorkspaceDir) {
    return this.runCommand(['-g', 'bg3', '-a', 'extract-package', '-s', pakPath, '-d', modWorkspaceDir]);
  }

  /**
   * Extract only the package entries whose internal path matches `regex`
   * (a .NET regular expression matched anywhere in the path, e.g.
   * `Localization/` or `MCM_blueprint\.json$`).
   */
  async extractPackageFiltered(pakPath, destDir, regex) {
    return this.runCommand(['-g', 'bg3', '-a', 'extract-package', '-s', pakPath, '-d', destDir, '-x', regex, '--use-regex']);
  }

  /**
   * List the entries of a package without extracting anything.
   * @returns {Promise<Array<{ path: string, size: number }>>}
   */
  async listPackage(pakPath) {
    const { stdout } = await this.runCommand(['-g', 'bg3', '-a', 'list-package', '-s', pakPath], { maxBuffer: 128 * 1024 * 1024 });
    const entries = [];
    for (const line of String(stdout).split(/\r?\n/)) {
      const parts = line.split('\t');
      if (parts.length < 2 || !parts[0]) continue;
      entries.push({ path: parts[0], size: Number(parts[1]) || 0 });
    }
    return entries;
  }

  async createPackage(modWorkspaceDir, outputPakPath) {
    return this.runCommand(['-g', 'bg3', '-a', 'create-package', '-s', modWorkspaceDir, '-d', outputPakPath]);
  }

  async convertLocaToXml(locaPath, xmlPath) {
    return this.runCommand(['-g', 'bg3', '-a', 'convert-loca', '-s', locaPath, '-d', xmlPath]);
  }

  async convertXmlToLoca(xmlPath, locaPath) {
    return this.runCommand(['-g', 'bg3', '-a', 'convert-loca', '-s', xmlPath, '-d', locaPath]);
  }
}

module.exports = DivineCliUtils;
