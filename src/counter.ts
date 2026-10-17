import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import * as util from 'util';
import { CountResult, ExtensionConfig, DirTreeNode } from './types';
import { shouldIgnoreByGitignore, initGitignoreParser, reloadGitignore } from './gitignoreParser';
import { isSubmodulePath, initSubmoduleDetector } from './submoduleDetector';
import { shouldIgnoreByExcludePatterns } from './excludePatterns';
import { getConfig } from './config';

const readdir = util.promisify(fs.readdir);
const readFile = util.promisify(fs.readFile);
const openFile = util.promisify(fs.open);
const closeFile = util.promisify(fs.close);

/**
 * 将路径转换为 posix 风格
 */
function toPosix(p: string): string {
    return p.split(path.sep).join('/');
}

/**
 * 创建空的目录树节点
 */
function createDirNode(name: string, path: string): DirTreeNode {
    return {
        name,
        path,
        lines: 0,
        fileCount: 0,
        children: new Map()
    };
}

/**
 * 检查文件是否可能是二进制文件
 * 扫描前 8KB，如果存在 NUL 字符或控制字符比例过高则视为二进制
 */
async function isLikelyBinary(filePath: string): Promise<boolean> {
    let fd: number | null = null;
    try {
        fd = await openFile(filePath, 'r');
        const buffer = Buffer.alloc(8192);
        const bytesRead = fs.readSync(fd, buffer, 0, 8192, 0);

        if (bytesRead === 0) {
            return false;
        }

        let controlChars = 0;
        for (let i = 0; i < bytesRead; i++) {
            const byte = buffer[i];
            if (byte === 0) {
                return true; // NUL 字符，肯定是二进制
            }
            // 控制字符（不含换行、回车、制表符）
            const isControl = byte < 7 || (byte > 13 && byte < 32);
            if (isControl) {
                controlChars++;
            }
        }

        const ratio = controlChars / bytesRead;
        return ratio > 0.3;
    } catch {
        return true; // 无法读取，假设为二进制跳过
    } finally {
        if (fd !== null) {
            await closeFile(fd);
        }
    }
}

/**
 * 统计文件行数
 */
async function countFileLines(filePath: string): Promise<number> {
    try {
        const content = await readFile(filePath, 'utf-8');
        if (content === '') {
            return 0;
        }
        return content.split('\n').length;
    } catch {
        return 0;
    }
}

/**
 * 检查文件名是否匹配 glob 模式
 */
function matchGlob(filename: string, pattern: string): boolean {
    // 简单的 glob 匹配实现
    // 支持 * 和 ? 通配符
    const regex = pattern
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*')
        .replace(/\?/g, '.');
    return new RegExp(`^${regex}$`, 'i').test(filename);
}

/**
 * 检查路径是否应该被排除
 */
function shouldExclude(
    relativePath: string,
    isDirectory: boolean,
    config: ExtensionConfig
): boolean {
    const parts = relativePath.split('/');
    const basename = parts[parts.length - 1] || '';

    // 检查目录排除
    if (isDirectory) {
        for (const part of parts) {
            if (config.excludeDirectories.includes(part)) {
                return true;
            }
        }
        return false;
    }

    // 检查文件排除
    for (const pattern of config.excludeFiles) {
        if (matchGlob(basename, pattern)) {
            return true;
        }
    }

    // 特殊模式匹配
    // git 元数据文件：worktree / 子模块根目录下的 .git 是指向 gitdir 的文件，不是源码
    if (basename === '.git') {
        return true;
    }

    // .env.*.local
    if (/^\.env\..*\.local$/i.test(basename)) {
        return true;
    }

    // npm/yarn/pnpm debug 日志
    if (/^(npm|yarn|pnpm)-debug\.log$/i.test(basename)) {
        return true;
    }

    // lock 文件
    if (/(package[-_]lock|pnpm-lock|yarn-lock)\.(json|ya?ml)$/i.test(basename)) {
        return true;
    }

    // IDE/构建产物
    if (
        /\.suo$/i.test(basename) ||
        /\.ntvs/i.test(basename) ||
        /\.njsproj$/i.test(basename) ||
        /\.sln$/i.test(basename) ||
        /\.sw.$/i.test(basename) ||
        /\.tsbuildinfo$/i.test(basename) ||
        /\.spv$/i.test(basename)
    ) {
        return true;
    }

    return false;
}

/**
 * 判断工作区内的某个相对路径是否应被排除
 *
 * 与遍历 `walk` 的判定保持一致：任意一级祖先目录被排除、目录/文件名命中排除规则、
 * 命中 gitignore、位于 git submodule 内，都算被排除。
 * 该函数同时用于遍历统计和文件监听过滤。
 */
function isExcludedPath(
    relativePath: string,
    isDirectory: boolean,
    config: ExtensionConfig
): boolean {
    const parts = relativePath.split('/').filter(part => part !== '');
    if (parts.length === 0) {
        return false;
    }

    // 任意一级祖先目录被排除，则整个路径都被排除
    // （遍历时正是靠跳过这些目录实现的，这里显式判断以支持完整路径）
    for (let i = 0; i < parts.length - 1; i++) {
        if (config.excludeDirectories.includes(parts[i])) {
            return true;
        }
    }

    // 路径自身的排除规则（目录名 / 文件名 / 特殊模式）
    if (shouldExclude(relativePath, isDirectory, config)) {
        return true;
    }

    // git submodule
    if (config.excludeSubmodules && isSubmodulePath(relativePath)) {
        return true;
    }

    // gitignore 与用户自定义排除模式
    // 目录模式（如 `dist/`、`third_party/`）只匹配带斜杠的形式，因此目录要多试一次
    const matchPaths = isDirectory ? [relativePath, relativePath + '/'] : [relativePath];

    if (config.useGitignore && matchPaths.some(p => shouldIgnoreByGitignore(p))) {
        return true;
    }

    if (matchPaths.some(p => shouldIgnoreByExcludePatterns(p, config.excludePatterns))) {
        return true;
    }

    return false;
}

/**
 * 将文件路径添加到目录树中
 */
function addToTree(root: DirTreeNode, relativePath: string, lines: number): void {
    const parts = relativePath.split('/');

    // 从根节点开始，逐级创建或获取子节点
    let currentNode = root;

    // 遍历所有目录部分（不包括文件名）
    for (let i = 0; i < parts.length - 1; i++) {
        const dirName = parts[i];
        if (!dirName) continue;

        if (!currentNode.children.has(dirName)) {
            const childPath = parts.slice(0, i + 1).join('/');
            currentNode.children.set(dirName, createDirNode(dirName, childPath));
        }

        const childNode = currentNode.children.get(dirName)!;
        // 向上累加行数和文件数到所有父目录
        childNode.lines += lines;
        childNode.fileCount += 1;
        currentNode = childNode;
    }

    // 根节点也累加
    root.lines += lines;
    root.fileCount += 1;
}

/**
 * 递归遍历并统计
 */
async function walk(
    dir: string,
    rootDir: string,
    config: ExtensionConfig,
    result: CountResult,
    treeRoot: DirTreeNode
): Promise<void> {
    let entries: fs.Dirent[];
    try {
        entries = await readdir(dir, { withFileTypes: true });
    } catch {
        return;
    }

    // 子模块整体跳过（子模块工作区根下 .git 是文件）
    // 工作区根目录本身不算子模块，因此需要排除
    if (config.excludeSubmodules && path.resolve(dir) !== path.resolve(rootDir)) {
        if (entries.some(entry => entry.name === '.git' && entry.isFile())) {
            return;
        }
    }

    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        const relativePath = toPosix(path.relative(rootDir, fullPath));

        // 跳过符号链接
        if (entry.isSymbolicLink()) {
            continue;
        }

        if (entry.isDirectory()) {
            // 排除目录 / gitignore / git submodule 统一判定
            if (isExcludedPath(relativePath, true, config)) {
                continue;
            }
            await walk(fullPath, rootDir, config, result, treeRoot);
            continue;
        }

        if (!entry.isFile()) {
            continue;
        }

        // 排除文件 / gitignore / git submodule 统一判定
        if (isExcludedPath(relativePath, false, config)) {
            continue;
        }

        // 检查是否为二进制文件
        if (await isLikelyBinary(fullPath)) {
            continue;
        }

        // 统计行数
        const lines = await countFileLines(fullPath);
        if (lines === 0) {
            continue;
        }

        result.totalLines += lines;
        result.totalFiles += 1;

        // 添加到目录树
        addToTree(treeRoot, relativePath, lines);

        // 按扩展名统计
        const ext = path.extname(entry.name) || '<no-ext>';
        result.byExtension.set(ext, (result.byExtension.get(ext) || 0) + lines);
    }
}

/**
 * 执行代码统计
 * @param forceRefresh 是否强制刷新（重新加载 gitignore）
 */
export async function countCodeLines(forceRefresh: boolean = false): Promise<CountResult | null> {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders || workspaceFolders.length === 0) {
        return null;
    }

    const rootDir = workspaceFolders[0].uri.fsPath;
    const config = getConfig();

    // 初始化或重新加载 gitignore
    if (forceRefresh) {
        initGitignoreParser(rootDir);
    } else {
        reloadGitignore();
    }

    // 初始化或重新加载子模块列表
    // 每次统计都重新解析 .gitmodules，避免首次统计时尚未初始化
    initSubmoduleDetector(rootDir);

    // 创建目录树根节点
    const treeRoot: DirTreeNode = createDirNode('(root)', '');

    const result: CountResult = {
        totalLines: 0,
        totalFiles: 0,
        directoryTree: treeRoot,
        byExtension: new Map(),
        timestamp: Date.now()
    };

    await walk(rootDir, rootDir, config, result, treeRoot);

    return result;
}

/**
 * 判断一次文件系统变更是否应当被忽略（用于文件监听，避免无谓的重新统计）
 *
 * 被排除目录（node_modules/.git/out 等）、被排除文件名、gitignore 命中的文件、
 * git submodule 内的变更都不应触发重新扫描。
 * @param fsPath 发生变更的绝对路径
 */
export function shouldIgnoreFsChange(fsPath: string): boolean {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders || workspaceFolders.length === 0) {
        return false;
    }

    const relativePath = toPosix(path.relative(workspaceFolders[0].uri.fsPath, fsPath));

    // 工作区根目录本身、以及工作区之外的路径：不做过滤，交给统计逻辑处理
    if (relativePath === '' || relativePath === '.' || relativePath.startsWith('../')) {
        return false;
    }

    const config = getConfig();

    // 判断变更目标是文件还是目录；路径可能已被删除，此时无法确定类型
    let isDirectory = false;
    let exists = true;
    try {
        isDirectory = fs.statSync(fsPath).isDirectory();
    } catch {
        exists = false;
    }

    if (!exists) {
        // 无法确定类型时，目录与文件规则都套用一遍
        return isExcludedPath(relativePath, true, config) || isExcludedPath(relativePath, false, config);
    }

    return isExcludedPath(relativePath, isDirectory, config);
}

/**
 * 创建防抖函数
 */
export function debounce<T extends (...args: unknown[]) => unknown>(
    fn: T,
    delay: number
): (...args: Parameters<T>) => void {
    let timer: NodeJS.Timeout | null = null;

    return function (this: unknown, ...args: Parameters<T>) {
        if (timer) {
            clearTimeout(timer);
        }
        timer = setTimeout(() => {
            fn.apply(this, args);
            timer = null;
        }, delay);
    };
}

/**
 * 格式化数字（添加千分位分隔符）
 */
export function formatNumber(num: number): string {
    return num.toLocaleString();
}
