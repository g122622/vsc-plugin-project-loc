import * as path from 'path';
import * as fs from 'fs';

/** 工作区根目录 */
let workspaceRoot: string | null = null;

/** 由 .gitmodules 解析出的子模块路径（posix 风格，相对于工作区根目录） */
let submodulePaths: Set<string> = new Set();

/**
 * 规范化相对路径：统一为 posix 风格、去掉 ./ 前缀和末尾斜杠
 */
function normalizeRelative(p: string): string {
    return p
        .split(/[\\/]+/)
        .filter(part => part !== '' && part !== '.')
        .join('/');
}

/**
 * 解析 .gitmodules 文件，获取子模块路径集合
 *
 * 文件格式示例：
 *   [submodule "vendor/foo"]
 *       path = vendor/foo
 *       url = https://example.com/foo.git
 */
function parseGitmodules(rootDir: string): Set<string> {
    const result = new Set<string>();
    const gitmodulesPath = path.join(rootDir, '.gitmodules');

    let content: string;
    try {
        content = fs.readFileSync(gitmodulesPath, 'utf-8');
    } catch {
        // 文件不存在或无法读取：没有登记的子模块
        return result;
    }

    let inSubmoduleSection = false;

    for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();

        if (line === '' || line.startsWith('#') || line.startsWith(';')) {
            continue;
        }

        // 段头：[submodule "name"] 或其他段
        const sectionMatch = /^\[(.+?)\]$/.exec(line);
        if (sectionMatch) {
            inSubmoduleSection = /^submodule\b/i.test(sectionMatch[1].trim());
            continue;
        }

        if (!inSubmoduleSection) {
            continue;
        }

        // 只取 path 键，值为子模块相对路径
        const pathMatch = /^path\s*=\s*(.+)$/i.exec(line);
        if (pathMatch) {
            // 去掉可能存在的引号
            const value = pathMatch[1].trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
            const normalized = normalizeRelative(value);
            if (normalized !== '') {
                result.add(normalized);
            }
        }
    }

    return result;
}

/**
 * 初始化子模块解析器
 * @param rootDir 工作区根目录
 */
export function initSubmoduleDetector(rootDir: string): void {
    workspaceRoot = rootDir;
    submodulePaths = parseGitmodules(rootDir);
}

/**
 * 判断相对路径是否位于（或等于）某个由 .gitmodules 登记的子模块
 * @param relativePath 相对于工作区根目录的路径
 */
export function isSubmodulePath(relativePath: string): boolean {
    if (submodulePaths.size === 0) {
        return false;
    }

    const normalized = normalizeRelative(relativePath);
    if (normalized === '') {
        return false;
    }

    if (submodulePaths.has(normalized)) {
        return true;
    }

    // 位于子模块内部
    for (const submodulePath of submodulePaths) {
        if (normalized.startsWith(submodulePath + '/')) {
            return true;
        }
    }

    return false;
}

/**
 * 获取当前登记的子模块路径（用于测试）
 */
export function getSubmodulePaths(): string[] {
    return [...submodulePaths];
}
