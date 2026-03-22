import * as vscode from 'vscode';

/**
 * 统计结果
 */
export interface CountResult {
    /** 总行数 */
    totalLines: number;
    /** 总文件数 */
    totalFiles: number;
    /** 按目录/包分布 */
    byDirectory: Map<string, number>;
    /** 按扩展名分布 */
    byExtension: Map<string, number>;
    /** 统计时间戳 */
    timestamp: number;
}

/**
 * 插件配置
 */
export interface ExtensionConfig {
    /** 要排除的目录名称列表 */
    excludeDirectories: string[];
    /** 要排除的文件名模式 */
    excludeFiles: string[];
    /** 是否使用 gitignore */
    useGitignore: boolean;
    /** 防抖延迟时间（毫秒） */
    debounceDelay: number;
}

/**
 * 详情面板视图类型
 */
export enum DetailViewType {
    ByDirectory = 'byDirectory',
    ByExtension = 'byExtension'
}

/**
 * QuickPick 项
 */
export interface StatQuickPickItem extends vscode.QuickPickItem {
    /** 所属视图类型 */
    viewType: DetailViewType;
    /** 统计值 */
    value: number;
}
