import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import * as util from 'util';
import { CountResult, ExtensionConfig, DirTreeNode } from './types';
import { shouldIgnoreByGitignore, initGitignoreParser, reloadGitignore } from './gitignoreParser';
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
        // 向上累加行数到所有父目录
        childNode.lines += lines;
        currentNode = childNode;
    }

    // 根节点也累加
    root.lines += lines;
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

    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        const relativePath = toPosix(path.relative(rootDir, fullPath));

        // 跳过符号链接
        if (entry.isSymbolicLink()) {
            continue;
        }

        if (entry.isDirectory()) {
            // 检查是否应该排除此目录
            if (shouldExclude(relativePath, true, config)) {
                continue;
            }
            // 检查 gitignore
            if (config.useGitignore && shouldIgnoreByGitignore(relativePath + '/')) {
                continue;
            }
            await walk(fullPath, rootDir, config, result, treeRoot);
            continue;
        }

        if (!entry.isFile()) {
            continue;
        }

        // 检查文件排除规则
        if (shouldExclude(relativePath, false, config)) {
            continue;
        }

        // 检查 gitignore
        if (config.useGitignore && shouldIgnoreByGitignore(relativePath)) {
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
