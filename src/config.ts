import * as vscode from 'vscode';
import { ExtensionConfig } from './types';

const CONFIG_SECTION = 'codeLineCounter';

/**
 * 获取插件配置
 */
export function getConfig(): ExtensionConfig {
    const config = vscode.workspace.getConfiguration(CONFIG_SECTION);

    return {
        excludeDirectories: config.get<string[]>('excludeDirectories', [
            'node_modules',
            '.git',
            'dist',
            'build',
            'out',
            '.vscode',
            '.idea',
            '.vs'
        ]),
        excludeFiles: config.get<string[]>('excludeFiles', [
            '.DS_Store',
            '*.lock',
            '*.log',
            '.env.local',
            '.env.*.local'
        ]),
        useGitignore: config.get<boolean>('useGitignore', true),
        excludeSubmodules: config.get<boolean>('excludeSubmodules', true),
        excludePatterns: config.get<string[]>('excludePatterns', []),
        debounceDelay: config.get<number>('debounceDelay', 500)
    };
}

/**
 * 监听配置变更
 */
export function onConfigChanged(callback: () => void): vscode.Disposable {
    return vscode.workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration(CONFIG_SECTION)) {
            callback();
        }
    });
}
