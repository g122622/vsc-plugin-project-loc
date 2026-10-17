import * as vscode from 'vscode';
import { getConfig, onConfigChanged } from './config';
import { countCodeLines, debounce, shouldIgnoreFsChange } from './counter';
import { initStatusBar, updateStatusBar, showLoading } from './statusBar';
import { initGitignoreParser } from './gitignoreParser';
import { initSubmoduleDetector } from './submoduleDetector';
import { StatsTreeDataProvider, createTreeView } from './treeDataProvider';
import { ExcludePatternsTreeDataProvider, ExcludePatternItem, createExcludePatternsView } from './excludeTreeDataProvider';
import { DetailViewType, CountResult } from './types';

// 全局变量
let disposables: vscode.Disposable[] = [];
let isCounting = false;
let treeDataProvider: StatsTreeDataProvider | null = null;
let excludeProvider: ExcludePatternsTreeDataProvider | null = null;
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
 * 写入排除模式列表
 *
 * 有工作区时写入项目设置（.vscode/settings.json，可随 Git 共享），
 * 否则退回用户全局设置。
 */
async function updateExcludePatterns(patterns: string[]): Promise<void> {
    const target = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0
        ? vscode.ConfigurationTarget.Workspace
        : vscode.ConfigurationTarget.Global;

    await vscode.workspace
        .getConfiguration('codeLineCounter')
        .update('excludePatterns', patterns, target);
}

/**
 * 添加一条排除规则（对齐搜索面板 files to exclude 的交互）
 */
async function addExcludePattern(): Promise<void> {
    const existing = getConfig().excludePatterns;

    const input = await vscode.window.showInputBox({
        title: '添加排除规则',
        prompt: 'gitignore 风格 glob，匹配工作区相对路径',
        placeHolder: '例如 third_party/ 或 **/*.min.js',
        ignoreFocusOut: true,
        validateInput: (value: string) => {
            const trimmed = value.trim();
            if (trimmed === '') {
                return '排除规则不能为空';
            }
            if (existing.includes(trimmed)) {
                return '该排除规则已存在';
            }
            return undefined;
        }
    });

    if (input === undefined) {
        return;
    }

    const pattern = input.trim();
    if (pattern === '' || existing.includes(pattern)) {
        return;
    }

    // 配置变更会触发重新统计，无需手动刷新
    await updateExcludePatterns([...existing, pattern]);
}

/**
 * 移除一条排除规则
 *
 * 从视图的悬浮按钮调用时会传入对应的节点；
 * 从命令面板直接调用时没有参数，此时用 QuickPick 让用户选择。
 */
async function removeExcludePattern(item?: ExcludePatternItem | string): Promise<void> {
    let pattern = typeof item === 'string' ? item : item?.pattern;

    const existing = getConfig().excludePatterns;

    if (!pattern) {
        if (existing.length === 0) {
            vscode.window.showInformationMessage('Code Line Counter: 当前没有排除规则');
            return;
        }

        pattern = await vscode.window.showQuickPick(existing, {
            title: '移除排除规则',
            placeHolder: '选择要移除的排除规则'
        });

        if (!pattern) {
            return;
        }
    }

    await updateExcludePatterns(existing.filter(p => p !== pattern));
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

    // 初始化「排除规则」视图
    excludeProvider = new ExcludePatternsTreeDataProvider();
    createExcludePatternsView(context, excludeProvider);

    // 注册命令：添加排除规则
    const addExcludeDisposable = vscode.commands.registerCommand(
        'codeLineCounter.addExcludePattern',
        addExcludePattern
    );
    disposables.push(addExcludeDisposable);
    context.subscriptions.push(addExcludeDisposable);

    // 注册命令：移除排除规则
    const removeExcludeDisposable = vscode.commands.registerCommand(
        'codeLineCounter.removeExcludePattern',
        removeExcludePattern
    );
    disposables.push(removeExcludeDisposable);
    context.subscriptions.push(removeExcludeDisposable);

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
        // 排除规则可能变化，刷新列表
        if (excludeProvider) {
            excludeProvider.refresh();
        }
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
