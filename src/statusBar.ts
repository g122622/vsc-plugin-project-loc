import * as vscode from 'vscode';
import { CountResult } from './types';
import { formatNumber } from './counter';

let statusBarItem: vscode.StatusBarItem | null = null;
let currentResult: CountResult | null = null;

/**
 * 初始化状态栏
 */
export function initStatusBar(): vscode.Disposable {
    statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    statusBarItem.command = 'codeLineCounter.showDetails';
    statusBarItem.tooltip = '代码行数统计（点击查看详情）';
    statusBarItem.text = '$(loading~spin) 统计中...';
    statusBarItem.show();

    return {
        dispose: () => {
            statusBarItem?.dispose();
            statusBarItem = null;
        }
    };
}

/**
 * 更新状态栏显示
 */
export function updateStatusBar(result: CountResult | null): void {
    if (!statusBarItem) {
        return;
    }

    currentResult = result;

    if (!result) {
        statusBarItem.text = '$(file-text) 无工作区';
        statusBarItem.tooltip = '请打开一个工作区文件夹';
        return;
    }

    const linesStr = formatNumber(result.totalLines);
    const filesStr = formatNumber(result.totalFiles);
    statusBarItem.text = `$(file-text) ${linesStr} 行 | ${filesStr} 文件`;
    statusBarItem.tooltip = `总计: ${linesStr} 行代码，${filesStr} 个文件\n点击查看详情`;
}

/**
 * 显示加载状态
 */
export function showLoading(): void {
    if (statusBarItem) {
        statusBarItem.text = '$(loading~spin) 统计中...';
    }
}

/**
 * 获取当前统计结果
 */
export function getCurrentResult(): CountResult | null {
    return currentResult;
}

/**
 * 隐藏状态栏
 */
export function hideStatusBar(): void {
    statusBarItem?.hide();
}

/**
 * 显示状态栏
 */
export function showStatusBar(): void {
    statusBarItem?.show();
}
