import * as vscode from 'vscode';
import { CountResult, DirTreeNode, DetailViewType } from './types';
import { formatNumber } from './counter';

/**
 * 树视图节点
 */
export class StatTreeItem extends vscode.TreeItem {
    constructor(
        public readonly node: DirTreeNode | null,
        public readonly label: string,
        public readonly value: number,
        public readonly isExtension: boolean,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState,
        public readonly fileCount?: number
    ) {
        super(label, collapsibleState);

        if (isExtension) {
            // 扩展名视图
            this.description = `${formatNumber(value)} 行`;
            this.iconPath = new vscode.ThemeIcon('file');
        } else if (node) {
            // 目录视图
            this.description = `${formatNumber(value)} 行${fileCount !== undefined ? ` · ${fileCount} 文件` : ''}`;
            this.iconPath = collapsibleState === vscode.TreeItemCollapsibleState.None
                ? new vscode.ThemeIcon('file-directory')
                : new vscode.ThemeIcon('folder');
            this.tooltip = `${node.path || '(root)'}\n行数: ${formatNumber(value)}`;
            this.contextValue = 'directory';
        } else {
            // 根节点（总览）
            this.description = `${formatNumber(value)} 行${fileCount !== undefined ? ` · ${fileCount} 文件` : ''}`;
            this.iconPath = new vscode.ThemeIcon('graph');
        }
    }
}

/**
 * 统计树视图数据提供者
 */
export class StatsTreeDataProvider implements vscode.TreeDataProvider<StatTreeItem> {
    private _onDidChangeTreeData: vscode.EventEmitter<StatTreeItem | undefined | null | void> = new vscode.EventEmitter<StatTreeItem | undefined | null | void>();
    readonly onDidChangeTreeData: vscode.Event<StatTreeItem | undefined | null | void> = this._onDidChangeTreeData.event;

    private currentResult: CountResult | null = null;
    private currentView: DetailViewType = DetailViewType.ByDirectory;

    /**
     * 刷新树视图
     */
    refresh(result: CountResult | null): void {
        this.currentResult = result;
        this._onDidChangeTreeData.fire();
    }

    /**
     * 切换视图类型
     */
    setViewType(viewType: DetailViewType): void {
        this.currentView = viewType;
        this._onDidChangeTreeData.fire();
    }

    /**
     * 获取当前视图类型
     */
    getViewType(): DetailViewType {
        return this.currentView;
    }

    /**
     * 获取树节点
     */
    getTreeItem(element: StatTreeItem): vscode.TreeItem {
        return element;
    }

    /**
     * 获取子节点
     */
    getChildren(element?: StatTreeItem): Thenable<StatTreeItem[]> {
        if (!this.currentResult) {
            return Promise.resolve([]);
        }

        // 扩展名视图
        if (this.currentView === DetailViewType.ByExtension) {
            return this.getExtensionChildren(element);
        }

        // 目录视图
        return this.getDirectoryChildren(element);
    }

    /**
     * 获取扩展名视图的子节点
     */
    private getExtensionChildren(element?: StatTreeItem): Thenable<StatTreeItem[]> {
        if (element || !this.currentResult) {
            // 扩展名视图没有子节点
            return Promise.resolve([]);
        }

        const result = this.currentResult;
        const items: StatTreeItem[] = [];

        // 添加总览
        items.push(new StatTreeItem(
            null,
            '总代码行数',
            result.totalLines,
            false,
            vscode.TreeItemCollapsibleState.None,
            result.totalFiles
        ));

        // 分隔线
        const sorted = [...result.byExtension.entries()].sort((a, b) => b[1] - a[1]);
        for (const [ext, value] of sorted) {
            const label = ext === '<no-ext>' ? '<无扩展名>' : ext;
            items.push(new StatTreeItem(
                null,
                label,
                value,
                true,
                vscode.TreeItemCollapsibleState.None
            ));
        }

        return Promise.resolve(items);
    }

    /**
     * 获取目录视图的子节点
     */
    private getDirectoryChildren(element?: StatTreeItem): Thenable<StatTreeItem[]> {
        if (!this.currentResult) {
            return Promise.resolve([]);
        }

        const result = this.currentResult;
        const tree = result.directoryTree;

        if (!element) {
            // 根级别：显示总览 + 顶级目录
            const items: StatTreeItem[] = [];

            // 添加总览
            items.push(new StatTreeItem(
                null,
                '总代码行数',
                result.totalLines,
                false,
                vscode.TreeItemCollapsibleState.None,
                result.totalFiles
            ));

            // 获取顶级目录的子节点
            const children = this.getSortedChildren(tree);
            for (const child of children) {
                const hasChildren = child.children.size > 0;
                items.push(new StatTreeItem(
                    child,
                    child.name,
                    child.lines,
                    false,
                    hasChildren ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None,
                    child.fileCount
                ));
            }

            return Promise.resolve(items);
        }

        // 获取子目录
        if (element.node) {
            const children = this.getSortedChildren(element.node);
            const items: StatTreeItem[] = [];

            for (const child of children) {
                const hasChildren = child.children.size > 0;
                items.push(new StatTreeItem(
                    child,
                    child.name,
                    child.lines,
                    false,
                    hasChildren ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None,
                    child.fileCount
                ));
            }

            return Promise.resolve(items);
        }

        return Promise.resolve([]);
    }

    /**
     * 获取排序后的子节点（按行数降序）
     */
    private getSortedChildren(node: DirTreeNode): DirTreeNode[] {
        return [...node.children.values()].sort((a, b) => b.lines - a.lines);
    }
}

/**
 * 创建树视图
 */
export function createTreeView(
    context: vscode.ExtensionContext,
    provider: StatsTreeDataProvider
): vscode.TreeView<StatTreeItem> {
    const treeView = vscode.window.createTreeView('codeLineCounterStats', {
        treeDataProvider: provider,
        showCollapseAll: true
    });

    context.subscriptions.push(treeView);

    return treeView;
}
