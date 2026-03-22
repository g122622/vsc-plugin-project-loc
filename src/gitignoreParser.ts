import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import ignore from 'ignore';

let ignoreInstance: ReturnType<typeof ignore> | null = null;
let gitignorePath: string | null = null;

/**
 * 初始化 gitignore 解析器
 * @param workspaceRoot 工作区根目录
 */
export function initGitignoreParser(workspaceRoot: string): void {
    gitignorePath = path.join(workspaceRoot, '.gitignore');
    ignoreInstance = null;

    if (fs.existsSync(gitignorePath)) {
        try {
            const content = fs.readFileSync(gitignorePath, 'utf-8');
            ignoreInstance = ignore().add(content);
        } catch (error) {
            console.error('Failed to parse .gitignore:', error);
            ignoreInstance = null;
        }
    }
}

/**
 * 检查路径是否应该被 gitignore 排除
 * @param relativePath 相对于工作区根目录的路径
 * @returns 是否应该排除
 */
export function shouldIgnoreByGitignore(relativePath: string): boolean {
    if (!ignoreInstance) {
        return false;
    }

    // 转换为 posix 风格路径
    const posixPath = relativePath.split(path.sep).join('/');

    // ignore 包会自动处理目录和文件
    return ignoreInstance.ignores(posixPath);
}

/**
 * 重新加载 gitignore
 */
export function reloadGitignore(): void {
    if (!gitignorePath) {
        return;
    }

    ignoreInstance = null;

    if (fs.existsSync(gitignorePath)) {
        try {
            const content = fs.readFileSync(gitignorePath, 'utf-8');
            ignoreInstance = ignore().add(content);
        } catch (error) {
            console.error('Failed to reload .gitignore:', error);
            ignoreInstance = null;
        }
    }
}

/**
 * 获取当前 ignore 实例（用于测试）
 */
export function getIgnoreInstance(): ReturnType<typeof ignore> | null {
    return ignoreInstance;
}
