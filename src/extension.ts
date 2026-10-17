import * as vscode from 'vscode';
import { getConfig, onConfigChanged } from './config';
import { countCodeLines, debounce, shouldIgnoreFsChange } from './counter';
import { initStatusBar, updateStatusBar, showLoading } from './statusBar';
import { initGitignoreParser } from './gitignoreParser';
import { initSubmoduleDetector } from './submoduleDetector';
import { StatsTreeDataProvider, createTreeView } from './treeDataProvider';
import { DetailViewType, CountResult } from './types';

// 全局变量
let disposables: vscode.Disposable[] = [];
let isCounting = false;
let treeDataProvider: StatsTreeDataProvider | null = null;
let currentResult: CountResult | null = null;

/**
 * 执行统计并更新状态栏和树视图
 */
async function performCount(): Promise<void> {
    if (isCounting) {
        return;
    }

    isCounting = true;
    showLoading();

    try {
        const result = await countCodeLines();
        currentResult = result;
        updateStatusBar(result);

        // 更新树视图
        if (treeDataProvider) {
            treeDataProvider.refresh(result);
        }
    } catch (error) {
        console.error('Code Line Counter: 统计失败', error);
        currentResult = null;
        updateStatusBar(null);
        if (treeDataProvider) {
            treeDataProvider.refresh(null);
        }
    } finally {
        isCounting = false;
    }
}

/**
 * 执行强制刷新统计
 */
async function performRefresh(): Promise<void> {
    if (isCounting) {
        return;
    }

    isCounting = true;
    showLoading();

    try {
        const result = await countCodeLines(true);
        currentResult = result;
        updateStatusBar(result);

        // 更新树视图
        if (treeDataProvider) {
            treeDataProvider.refresh(result);
        }

        vscode.window.showInformationMessage('Code Line Counter: 统计已刷新');
    } catch (error) {
        console.error('Code Line Counter: 刷新失败', error);
        currentResult = null;
        updateStatusBar(null);
        if (treeDataProvider) {
            treeDataProvider.refresh(null);
        }
    } finally {
        isCounting = false;
    }
}

/**
 * 切换到目录视图
 */
function switchToDirectoryView(): void {
    if (treeDataProvider) {
        treeDataProvider.setViewType(DetailViewType.ByDirectory);
        vscode.window.showInformationMessage('Code Line Counter: 已切换到目录视图');
    }
}

/**
 * 切换到扩展名视图
 */
function switchToExtensionView(): void {
    if (treeDataProvider) {
        treeDataProvider.setViewType(DetailViewType.ByExtension);
        vscode.window.showInformationMessage('Code Line Counter: 已切换到扩展名视图');
    }
}

/**
 * 聚焦到统计视图
 */
function focusView(): void {
    vscode.commands.executeCommand('codeLineCounterStats.focus');
}

/**
 * 创建防抖后的统计函数
 */
function createDebouncedCount(): (...args: unknown[]) => void {
    const config = getConfig();
    return debounce(performCount, config.debounceDelay);
}

export function activate(context: vscode.ExtensionContext): void {
    console.log('Code Line Counter: 扩展已激活');

    const workspaceFolders = vscode.workspace.workspaceFolders;

    // 如果有工作区，初始化 gitignore 与子模块解析器
    if (workspaceFolders && workspaceFolders.length > 0) {
        initGitignoreParser(workspaceFolders[0].uri.fsPath);
        initSubmoduleDetector(workspaceFolders[0].uri.fsPath);
    }

    // 初始化状态栏
    const statusBarDisposable = initStatusBar();
    disposables.push(statusBarDisposable);

    // 初始化树视图数据提供者
    treeDataProvider = new StatsTreeDataProvider();
    createTreeView(context, treeDataProvider);

    // 注册命令：刷新统计
    const refreshDisposable = vscode.commands.registerCommand(
        'codeLineCounter.refresh',
        performRefresh
    );
    disposables.push(refreshDisposable);
    context.subscriptions.push(refreshDisposable);

    // 注册命令：聚焦视图
    const focusViewDisposable = vscode.commands.registerCommand(
        'codeLineCounter.focusView',
        focusView
    );
    disposables.push(focusViewDisposable);
    context.subscriptions.push(focusViewDisposable);

    // 注册命令：切换到目录视图
    const switchToDirDisposable = vscode.commands.registerCommand(
        'codeLineCounter.switchToDirectory',
        switchToDirectoryView
    );
    disposables.push(switchToDirDisposable);
    context.subscriptions.push(switchToDirDisposable);

    // 注册命令：切换到扩展名视图
    const switchToExtDisposable = vscode.commands.registerCommand(
        'codeLineCounter.switchToExtension',
        switchToExtensionView
    );
    disposables.push(switchToExtDisposable);
    context.subscriptions.push(switchToExtDisposable);

    // 创建防抖统计函数
    let debouncedCount = createDebouncedCount();

    // 监听配置变更
    const configChangeDisposable = onConfigChanged(() => {
        console.log('Code Line Counter: 配置已变更');
        // 重新创建防抖函数（可能延迟时间变了）
        debouncedCount = createDebouncedCount();
        // 重新统计
        performCount();
    });
    disposables.push(configChangeDisposable);
    context.subscriptions.push(configChangeDisposable);

    // 监听文件系统变更
    const fileWatcher = vscode.workspace.createFileSystemWatcher('**/*');

    // 被排除的目录/文件（含 gitignore 与 git submodule）变更时不触发重新统计
    const onFsEvent = (uri: vscode.Uri): void => {
        if (shouldIgnoreFsChange(uri.fsPath)) {
            return;
        }
        debouncedCount();
    };

    const onDidChangeDisposable = fileWatcher.onDidChange(onFsEvent);
    const onDidCreateDisposable = fileWatcher.onDidCreate(onFsEvent);
    const onDidDeleteDisposable = fileWatcher.onDidDelete(onFsEvent);

    disposables.push(fileWatcher, onDidChangeDisposable, onDidCreateDisposable, onDidDeleteDisposable);
    context.subscriptions.push(fileWatcher, onDidChangeDisposable, onDidCreateDisposable, onDidDeleteDisposable);

    // 监听工作区变更
    const workspaceChangeDisposable = vscode.workspace.onDidChangeWorkspaceFolders((event) => {
        console.log('Code Line Counter: 工作区已变更', event);
        if (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0) {
            initGitignoreParser(vscode.workspace.workspaceFolders[0].uri.fsPath);
            initSubmoduleDetector(vscode.workspace.workspaceFolders[0].uri.fsPath);
            performCount();
        } else {
            currentResult = null;
            updateStatusBar(null);
            if (treeDataProvider) {
                treeDataProvider.refresh(null);
            }
        }
    });
    disposables.push(workspaceChangeDisposable);
    context.subscriptions.push(workspaceChangeDisposable);

    // 初始统计
    performCount();

    console.log('Code Line Counter: 初始化完成');
}

export function deactivate(): void {
    console.log('Code Line Counter: 扩展已停用');

    // 清理所有订阅
    for (const disposable of disposables) {
        disposable.dispose();
    }
    disposables = [];
}
