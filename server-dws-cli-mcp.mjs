#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { execFile } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);
const server = new Server(
  { name: "dws-cli-mcp", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

// ─── Tool definitions ──────────────────────────────────────────────────────────
const TOOLS = [
  // ── 通讯录 contact ──────────────────────────────────────────────────────────
  {
    name: "dingtalk_contact_user_search",
    description: "按姓名/职位等关键词搜索钉钉通讯录用户，返回 userId 等信息",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "搜索关键词（姓名、职位等）" }
      },
      required: ["query"]
    }
  },
  {
    name: "dingtalk_contact_user_get",
    description: "根据 userId 批量获取用户详细信息（姓名、部门、邮箱等）",
    inputSchema: {
      type: "object",
      properties: {
        user_ids: { type: "string", description: "逗号分隔的 userId 列表" }
      },
      required: ["user_ids"]
    }
  },
  {
    name: "dingtalk_contact_user_get_self",
    description: "获取当前登录用户的个人信息",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "dingtalk_contact_user_search_mobile",
    description: "根据手机号查找钉钉用户",
    inputSchema: {
      type: "object",
      properties: {
        mobile: { type: "string", description: "手机号" }
      },
      required: ["mobile"]
    }
  },
  {
    name: "dingtalk_contact_dept_search",
    description: "按关键词搜索组织架构中的部门",
    inputSchema: {
      type: "object",
      properties: {
        keyword: { type: "string", description: "部门名称关键词" }
      },
      required: ["keyword"]
    }
  },
  {
    name: "dingtalk_contact_dept_list_members",
    description: "列出指定部门的所有成员",
    inputSchema: {
      type: "object",
      properties: {
        dept_id: { type: "string", description: "部门 ID" }
      },
      required: ["dept_id"]
    }
  },
  // ── 群聊消息 chat ────────────────────────────────────────────────────────────
  {
    name: "dingtalk_chat_send_message",
    description: "以当前用户身份向群聊或个人发送消息。发群聊用 group_id；发单聊用 user_id（userId）或 open_dingtalk_id（openDingTalkId）；三者选其一",
    inputSchema: {
      type: "object",
      properties: {
        group_id: { type: "string", description: "群聊 openConversationId（发群聊时必填）" },
        user_id: { type: "string", description: "接收人 userId（发单聊时与 open_dingtalk_id 二选一）" },
        open_dingtalk_id: { type: "string", description: "接收人 openDingTalkId（发单聊时与 user_id 二选一）" },
        title: { type: "string", description: "消息标题（可选，不填时自动从内容截取）" },
        text: { type: "string", description: "消息内容，支持 Markdown" }
      },
      required: ["text"]
    }
  },
  {
    name: "dingtalk_chat_send_by_bot",
    description: "以机器人身份向群聊或单聊发送消息。发群聊用 group_id；发单聊用 users",
    inputSchema: {
      type: "object",
      properties: {
        robot_code: { type: "string", description: "机器人 robotCode（必填）" },
        group_id: { type: "string", description: "群聊 openConversationId（发群消息时必填）" },
        users: { type: "string", description: "单聊接收者 userId 列表，逗号分隔，最多 20 个（发单聊时必填）" },
        title: { type: "string", description: "消息标题（必填）" },
        text: { type: "string", description: "消息内容，支持 Markdown（必填）" }
      },
      required: ["robot_code", "title", "text"]
    }
  },
  {
    name: "dingtalk_chat_send_by_webhook",
    description: "通过自定义机器人 Webhook token 向群聊发送消息",
    inputSchema: {
      type: "object",
      properties: {
        token: { type: "string", description: "Webhook token（access_token 的值，必填）" },
        title: { type: "string", description: "消息标题（必填）" },
        text: { type: "string", description: "消息内容（必填）" },
        at_all: { type: "boolean", description: "是否 @所有人" },
        at_users: { type: "string", description: "按 userId @ 指定人，逗号分隔" }
      },
      required: ["token", "title", "text"]
    }
  },
  {
    name: "dingtalk_chat_message_list",
    description: "拉取指定群聊的最近消息记录（仅支持群聊，单聊请用 list-direct）",
    inputSchema: {
      type: "object",
      properties: {
        group_id: { type: "string", description: "群聊 openConversationId（必填）" },
        limit: { type: "number", description: "消息数量，默认 50" }
      },
      required: ["group_id"]
    }
  },
  {
    name: "dingtalk_chat_message_list_all",
    description: "按时间范围分页搜索历史消息（包含单聊和群聊）",
    inputSchema: {
      type: "object",
      properties: {
        start: { type: "string", description: "起始时间，格式 yyyy-MM-dd HH:mm:ss（必填）" },
        end: { type: "string", description: "结束时间，格式 yyyy-MM-dd HH:mm:ss（必填）" },
        limit: { type: "number", description: "每页返回数量，默认 50" }
      },
      required: ["start", "end"]
    }
  },
  {
    name: "dingtalk_chat_message_search",
    description: "按关键词搜索消息记录",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "搜索关键词（必填）" },
        group_id: { type: "string", description: "限定群聊 openConversationId（可选）" },
        start: { type: "string", description: "开始时间，ISO-8601（必填）" },
        end: { type: "string", description: "结束时间，ISO-8601（必填）" },
        limit: { type: "number", description: "返回数量，默认 100" }
      },
      required: ["query", "start", "end"]
    }
  },
  {
    name: "dingtalk_chat_message_list_mentions",
    description: "获取当前用户被 @ 的消息列表",
    inputSchema: {
      type: "object",
      properties: {
        start: { type: "string", description: "开始时间，ISO-8601（必填）" },
        end: { type: "string", description: "结束时间，ISO-8601（必填）" },
        group_id: { type: "string", description: "限定群聊（可选）" },
        limit: { type: "number", description: "返回数量，默认 50" }
      },
      required: ["start", "end"]
    }
  },
  {
    name: "dingtalk_chat_message_list_unread",
    description: "获取当前用户有未读消息的会话列表",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "dingtalk_chat_group_create",
    description: "创建群聊",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "群名称（必填）" },
        users: { type: "string", description: "成员 userId 列表，逗号分隔（必填）" }
      },
      required: ["name", "users"]
    }
  },
  {
    name: "dingtalk_chat_group_members",
    description: "列出群成员",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "群 openConversationId（必填）" }
      },
      required: ["id"]
    }
  },
  {
    name: "dingtalk_chat_group_members_add",
    description: "向群聊添加成员",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "群 openConversationId（必填）" },
        users: { type: "string", description: "要添加的 userId 列表，逗号分隔（必填）" }
      },
      required: ["id", "users"]
    }
  },
  {
    name: "dingtalk_chat_search",
    description: "按关键词搜索用户所在的群聊",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "群名称关键词（必填）" }
      },
      required: ["query"]
    }
  },
  // ── 日历 calendar ────────────────────────────────────────────────────────────
  {
    name: "dingtalk_calendar_event_list",
    description: "查看指定时间段内的日程列表",
    inputSchema: {
      type: "object",
      properties: {
        start_time: { type: "string", description: "起始时间（ISO 8601），默认今天" },
        end_time: { type: "string", description: "结束时间（ISO 8601）" }
      }
    }
  },
  {
    name: "dingtalk_calendar_event_create",
    description: "创建新日程",
    inputSchema: {
      type: "object",
      properties: {
        summary: { type: "string", description: "日程标题" },
        start_time: { type: "string", description: "开始时间（ISO 8601）" },
        end_time: { type: "string", description: "结束时间（ISO 8601）" },
        attendees: { type: "string", description: "参与者 userId，逗号分隔" },
        description: { type: "string", description: "日程描述" }
      },
      required: ["summary", "start_time", "end_time"]
    }
  },
  {
    name: "dingtalk_calendar_event_get",
    description: "获取日程详情",
    inputSchema: {
      type: "object",
      properties: {
        event_id: { type: "string", description: "日程 ID" }
      },
      required: ["event_id"]
    }
  },
  {
    name: "dingtalk_calendar_event_update",
    description: "更新日程信息（时间、标题、参与者等）",
    inputSchema: {
      type: "object",
      properties: {
        event_id: { type: "string", description: "日程 ID" },
        summary: { type: "string", description: "新标题" },
        start_time: { type: "string", description: "新开始时间" },
        end_time: { type: "string", description: "新结束时间" },
        description: { type: "string", description: "新描述" }
      },
      required: ["event_id"]
    }
  },
  {
    name: "dingtalk_calendar_event_delete",
    description: "删除日程",
    inputSchema: {
      type: "object",
      properties: {
        event_id: { type: "string", description: "日程 ID" }
      },
      required: ["event_id"]
    }
  },
  {
    name: "dingtalk_calendar_busy_search",
    description: "查询一组用户的忙闲时间段",
    inputSchema: {
      type: "object",
      properties: {
        user_ids: { type: "string", description: "逗号分隔的 userId" },
        start_time: { type: "string", description: "查询起始时间" },
        end_time: { type: "string", description: "查询结束时间" }
      },
      required: ["user_ids", "start_time", "end_time"]
    }
  },
  {
    name: "dingtalk_calendar_event_suggest",
    description: "根据参与者忙闲数据推荐可用会议时间段",
    inputSchema: {
      type: "object",
      properties: {
        attendees: { type: "string", description: "参与者 userId，逗号分隔" },
        duration_minutes: { type: "number", description: "会议时长（分钟）" },
        start_time: { type: "string", description: "候选范围起始时间" },
        end_time: { type: "string", description: "候选范围结束时间" }
      },
      required: ["attendees", "duration_minutes"]
    }
  },
  // ── 待办 todo ────────────────────────────────────────────────────────────────
  {
    name: "dingtalk_todo_task_list",
    description: "列出当前用户的待办任务",
    inputSchema: {
      type: "object",
      properties: {
        done: { type: "boolean", description: "true=已完成，false=未完成（默认 false）" }
      }
    }
  },
  {
    name: "dingtalk_todo_task_create",
    description: "创建待办任务",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "任务标题" },
        due_time: { type: "string", description: "截止时间（ISO 8601）" },
        executors: { type: "string", description: "执行人 userId，逗号分隔" },
        description: { type: "string", description: "任务描述" }
      },
      required: ["title"]
    }
  },
  {
    name: "dingtalk_todo_task_get",
    description: "获取待办任务详情",
    inputSchema: {
      type: "object",
      properties: {
        task_id: { type: "string", description: "任务 ID" }
      },
      required: ["task_id"]
    }
  },
  {
    name: "dingtalk_todo_task_update",
    description: "更新待办任务（标题、截止时间等）",
    inputSchema: {
      type: "object",
      properties: {
        task_id: { type: "string", description: "任务 ID" },
        title: { type: "string", description: "新标题" },
        due_time: { type: "string", description: "新截止时间" },
        description: { type: "string", description: "新描述" }
      },
      required: ["task_id"]
    }
  },
  {
    name: "dingtalk_todo_task_done",
    description: "将待办任务标记为已完成或未完成",
    inputSchema: {
      type: "object",
      properties: {
        task_id: { type: "string", description: "任务 ID" },
        done: { type: "boolean", description: "true=完成，false=撤销完成" }
      },
      required: ["task_id"]
    }
  },
  {
    name: "dingtalk_todo_task_delete",
    description: "删除待办任务",
    inputSchema: {
      type: "object",
      properties: {
        task_id: { type: "string", description: "任务 ID" }
      },
      required: ["task_id"]
    }
  },
  // ── 审批 oa ──────────────────────────────────────────────────────────────────
  {
    name: "dingtalk_oa_approval_list_pending",
    description: "列出待我审批的审批单",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "dingtalk_oa_approval_list_initiated",
    description: "列出我发起的审批单",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "dingtalk_oa_approval_detail",
    description: "查看审批单详情（表单字段、状态、流程）",
    inputSchema: {
      type: "object",
      properties: {
        instance_id: { type: "string", description: "审批流程实例 ID" }
      },
      required: ["instance_id"]
    }
  },
  {
    name: "dingtalk_oa_approval_approve",
    description: "审批通过一条审批单",
    inputSchema: {
      type: "object",
      properties: {
        instance_id: { type: "string", description: "审批流程实例 ID" },
        task_id: { type: "string", description: "审批任务 ID（可通过 tasks 获取）" },
        remark: { type: "string", description: "审批意见" }
      },
      required: ["instance_id", "task_id"]
    }
  },
  {
    name: "dingtalk_oa_approval_reject",
    description: "拒绝一条审批单",
    inputSchema: {
      type: "object",
      properties: {
        instance_id: { type: "string", description: "审批流程实例 ID" },
        task_id: { type: "string", description: "审批任务 ID" },
        remark: { type: "string", description: "拒绝原因" }
      },
      required: ["instance_id", "task_id"]
    }
  },
  {
    name: "dingtalk_oa_approval_tasks",
    description: "列出当前用户的待审批任务 ID 列表",
    inputSchema: { type: "object", properties: {} }
  },
  // ── 考勤 attendance ──────────────────────────────────────────────────────────
  {
    name: "dingtalk_attendance_record_get",
    description: "查询用户的打卡记录",
    inputSchema: {
      type: "object",
      properties: {
        user_id: { type: "string", description: "用户 ID（默认当前用户）" },
        start_date: { type: "string", description: "起始日期 YYYY-MM-DD" },
        end_date: { type: "string", description: "结束日期 YYYY-MM-DD" }
      },
      required: ["start_date", "end_date"]
    }
  },
  {
    name: "dingtalk_attendance_summary",
    description: "获取用户考勤汇总（迟到、早退、旷工、加班统计）",
    inputSchema: {
      type: "object",
      properties: {
        user_id: { type: "string", description: "用户 ID（默认当前用户）" },
        year_month: { type: "string", description: "年月 YYYY-MM" }
      }
    }
  },
  // ── DING 消息 ding ────────────────────────────────────────────────────────────
  {
    name: "dingtalk_ding_message_send",
    description: "发送 DING 消息（高优先级通知，支持应用内/短信/电话）",
    inputSchema: {
      type: "object",
      properties: {
        users: { type: "string", description: "接收者 userId 列表，逗号分隔（必填）" },
        content: { type: "string", description: "消息内容（必填）" },
        type: { type: "string", description: "提醒方式：1=应用内，2=短信，4=电话（默认 1）" },
        robot_code: { type: "string", description: "使用的机器人 robotCode（可选）" }
      },
      required: ["users", "content"]
    }
  },
  // ── 日志 report ───────────────────────────────────────────────────────────────
  {
    name: "dingtalk_report_template_list",
    description: "列出当前用户可用的日志模板",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "dingtalk_report_template_detail",
    description: "获取日志模板的字段结构",
    inputSchema: {
      type: "object",
      properties: {
        template_name: { type: "string", description: "模板名称（如 日报、周报）" }
      },
      required: ["template_name"]
    }
  },
  {
    name: "dingtalk_report_create",
    description: "提交一份日志（日报/周报等）",
    inputSchema: {
      type: "object",
      properties: {
        template_name: { type: "string", description: "日志模板名称" },
        contents: { type: "string", description: "日志内容（JSON 格式，与模板字段对应）" }
      },
      required: ["template_name", "contents"]
    }
  },
  {
    name: "dingtalk_report_list",
    description: "列出收到的他人日志",
    inputSchema: {
      type: "object",
      properties: {
        count: { type: "number", description: "数量，默认 20" }
      }
    }
  },
  {
    name: "dingtalk_report_sent",
    description: "列出自己发送的日志",
    inputSchema: {
      type: "object",
      properties: {
        count: { type: "number", description: "数量，默认 20" }
      }
    }
  },
  // ── AI 表格 aitable ───────────────────────────────────────────────────────────
  {
    name: "dingtalk_aitable_base_list",
    description: "列出当前用户可访问的 AI 表格（Base）",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "dingtalk_aitable_base_search",
    description: "按名称关键词搜索 AI 表格",
    inputSchema: {
      type: "object",
      properties: {
        keyword: { type: "string", description: "Base 名称关键词" }
      },
      required: ["keyword"]
    }
  },
  {
    name: "dingtalk_aitable_base_create",
    description: "创建新的 AI 表格（Base）",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Base 名称" }
      },
      required: ["name"]
    }
  },
  {
    name: "dingtalk_aitable_table_get",
    description: "列出 Base 中的所有数据表",
    inputSchema: {
      type: "object",
      properties: {
        base_id: { type: "string", description: "Base ID" }
      },
      required: ["base_id"]
    }
  },
  {
    name: "dingtalk_aitable_record_query",
    description: "查询数据表中的记录（支持过滤、排序、分页）",
    inputSchema: {
      type: "object",
      properties: {
        base_id: { type: "string", description: "Base ID" },
        table_id: { type: "string", description: "数据表 ID" },
        filter: { type: "string", description: "过滤条件（公式字符串）" },
        sort: { type: "string", description: "排序（JSON 格式）" },
        limit: { type: "number", description: "返回记录数，默认 20" }
      },
      required: ["base_id", "table_id"]
    }
  },
  {
    name: "dingtalk_aitable_record_create",
    description: "向数据表插入一条或多条记录",
    inputSchema: {
      type: "object",
      properties: {
        base_id: { type: "string", description: "Base ID" },
        table_id: { type: "string", description: "数据表 ID" },
        records: { type: "string", description: "记录数组（JSON 格式，每项为 {fields: {...}}）" }
      },
      required: ["base_id", "table_id", "records"]
    }
  },
  {
    name: "dingtalk_aitable_record_update",
    description: "更新数据表中已有记录的字段值",
    inputSchema: {
      type: "object",
      properties: {
        base_id: { type: "string", description: "Base ID" },
        table_id: { type: "string", description: "数据表 ID" },
        records: { type: "string", description: "记录数组（JSON 格式，每项含 recordId 和 fields）" }
      },
      required: ["base_id", "table_id", "records"]
    }
  },
  {
    name: "dingtalk_aitable_record_delete",
    description: "删除数据表中的一条或多条记录",
    inputSchema: {
      type: "object",
      properties: {
        base_id: { type: "string", description: "Base ID" },
        table_id: { type: "string", description: "数据表 ID" },
        record_ids: { type: "string", description: "逗号分隔的 recordId 列表" }
      },
      required: ["base_id", "table_id", "record_ids"]
    }
  },
  {
    name: "dingtalk_aitable_field_get",
    description: "获取数据表的字段定义列表",
    inputSchema: {
      type: "object",
      properties: {
        base_id: { type: "string", description: "Base ID" },
        table_id: { type: "string", description: "数据表 ID" }
      },
      required: ["base_id", "table_id"]
    }
  },
  // ── 文档 doc ──────────────────────────────────────────────────────────────────
  {
    name: "dingtalk_doc_search",
    description: "按关键词搜索钉钉文档",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "搜索关键词" }
      },
      required: ["query"]
    }
  },
  {
    name: "dingtalk_doc_list",
    description: "列出文件夹或知识库中的文件/子文件夹",
    inputSchema: {
      type: "object",
      properties: {
        parent_id: { type: "string", description: "父节点 ID（空则列出根目录）" }
      }
    }
  },
  {
    name: "dingtalk_doc_read",
    description: "以 Markdown 格式读取钉钉文档内容",
    inputSchema: {
      type: "object",
      properties: {
        doc_id: { type: "string", description: "文档 ID" }
      },
      required: ["doc_id"]
    }
  },
  {
    name: "dingtalk_doc_create",
    description: "在指定位置创建新钉钉文档",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "文档标题" },
        parent_id: { type: "string", description: "父文件夹 ID" },
        content: { type: "string", description: "初始内容（Markdown）" }
      },
      required: ["title"]
    }
  },
  {
    name: "dingtalk_doc_update",
    description: "覆盖更新钉钉文档的正文内容",
    inputSchema: {
      type: "object",
      properties: {
        doc_id: { type: "string", description: "文档 ID" },
        content: { type: "string", description: "新内容（Markdown）" }
      },
      required: ["doc_id", "content"]
    }
  },
  {
    name: "dingtalk_doc_info",
    description: "获取文档/文件的元数据（标题、类型、所有者、路径）",
    inputSchema: {
      type: "object",
      properties: {
        doc_id: { type: "string", description: "文档 ID" }
      },
      required: ["doc_id"]
    }
  },
  {
    name: "dingtalk_doc_comment_list",
    description: "列出文档的评论列表",
    inputSchema: {
      type: "object",
      properties: {
        doc_id: { type: "string", description: "文档 ID" }
      },
      required: ["doc_id"]
    }
  },
  // ── 钉盘 drive ────────────────────────────────────────────────────────────────
  {
    name: "dingtalk_drive_list",
    description: "列出钉盘文件夹内的文件和子文件夹",
    inputSchema: {
      type: "object",
      properties: {
        parent_id: { type: "string", description: "文件夹 ID（空则列出根目录）" }
      }
    }
  },
  {
    name: "dingtalk_drive_info",
    description: "获取钉盘文件/文件夹的元数据",
    inputSchema: {
      type: "object",
      properties: {
        file_id: { type: "string", description: "文件或文件夹 ID" }
      },
      required: ["file_id"]
    }
  },
  {
    name: "dingtalk_drive_mkdir",
    description: "在钉盘中创建新文件夹",
    inputSchema: {
      type: "object",
      properties: {
        parent_id: { type: "string", description: "父文件夹 ID" },
        name: { type: "string", description: "新文件夹名称" }
      },
      required: ["name"]
    }
  },
  {
    name: "dingtalk_drive_download",
    description: "获取钉盘文件的临时下载链接",
    inputSchema: {
      type: "object",
      properties: {
        file_id: { type: "string", description: "文件 ID" }
      },
      required: ["file_id"]
    }
  },
  // ── AI 听记 minutes ───────────────────────────────────────────────────────────
  {
    name: "dingtalk_minutes_list_mine",
    description: "列出我创建的 AI 听记（会议纪要）",
    inputSchema: {
      type: "object",
      properties: {
        keyword: { type: "string", description: "标题关键词（可选）" },
        count: { type: "number", description: "返回数量，默认 20" }
      }
    }
  },
  {
    name: "dingtalk_minutes_list_shared",
    description: "列出他人共享给我的 AI 听记",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "dingtalk_minutes_get_info",
    description: "获取听记基本信息（标题、时长、参与者等）",
    inputSchema: {
      type: "object",
      properties: {
        minutes_id: { type: "string", description: "听记 ID" }
      },
      required: ["minutes_id"]
    }
  },
  {
    name: "dingtalk_minutes_get_summary",
    description: "获取 AI 听记的智能摘要",
    inputSchema: {
      type: "object",
      properties: {
        minutes_id: { type: "string", description: "听记 ID" }
      },
      required: ["minutes_id"]
    }
  },
  {
    name: "dingtalk_minutes_get_todos",
    description: "获取从听记中提取的待办事项",
    inputSchema: {
      type: "object",
      properties: {
        minutes_id: { type: "string", description: "听记 ID" }
      },
      required: ["minutes_id"]
    }
  },
  {
    name: "dingtalk_minutes_get_transcription",
    description: "获取 AI 听记的完整语音转文字记录",
    inputSchema: {
      type: "object",
      properties: {
        minutes_id: { type: "string", description: "听记 ID" }
      },
      required: ["minutes_id"]
    }
  },
  // ── 邮箱 mail ────────────────────────────────────────────────────────────────
  {
    name: "dingtalk_mail_message_list",
    description: "按 KQL 关键词搜索邮件",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "KQL 搜索词（如 from:xxx subject:yyy）" },
        count: { type: "number", description: "返回数量，默认 20" }
      },
      required: ["query"]
    }
  },
  {
    name: "dingtalk_mail_message_send",
    description: "发送邮件",
    inputSchema: {
      type: "object",
      properties: {
        to: { type: "string", description: "收件人邮件地址，逗号分隔" },
        subject: { type: "string", description: "邮件主题" },
        body: { type: "string", description: "邮件正文（HTML 或纯文本）" },
        cc: { type: "string", description: "抄送地址，逗号分隔（可选）" }
      },
      required: ["to", "subject", "body"]
    }
  },
  // ── 在线电子表格 sheet ────────────────────────────────────────────────────────
  {
    name: "dingtalk_sheet_read",
    description: "读取在线电子表格（axls）指定区域的数据",
    inputSchema: {
      type: "object",
      properties: {
        sheet_id: { type: "string", description: "电子表格 ID" },
        range: { type: "string", description: "单元格区域，如 Sheet1!A1:C10" }
      },
      required: ["sheet_id", "range"]
    }
  },
  {
    name: "dingtalk_sheet_update",
    description: "向在线电子表格指定区域写入数据",
    inputSchema: {
      type: "object",
      properties: {
        sheet_id: { type: "string", description: "电子表格 ID" },
        range: { type: "string", description: "写入区域，如 Sheet1!A1" },
        values: { type: "string", description: "数据（二维数组 JSON 格式）" }
      },
      required: ["sheet_id", "range", "values"]
    }
  },
  {
    name: "dingtalk_sheet_append",
    description: "向在线电子表格末尾追加数据",
    inputSchema: {
      type: "object",
      properties: {
        sheet_id: { type: "string", description: "电子表格 ID" },
        range: { type: "string", description: "追加目标范围（指定工作表）" },
        values: { type: "string", description: "数据（二维数组 JSON 格式）" }
      },
      required: ["sheet_id", "range", "values"]
    }
  },
  // ── 知识库 wiki ───────────────────────────────────────────────────────────────
  {
    name: "dingtalk_wiki_space_list",
    description: "列出当前用户可访问的知识库空间",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "dingtalk_wiki_space_search",
    description: "按关键词搜索知识库空间",
    inputSchema: {
      type: "object",
      properties: {
        keyword: { type: "string", description: "空间名称关键词" }
      },
      required: ["keyword"]
    }
  },
  {
    name: "dingtalk_wiki_node_list",
    description: "列出知识库空间中的节点树（文档与文件夹结构）",
    inputSchema: {
      type: "object",
      properties: {
        space_id: { type: "string", description: "知识库空间 ID" },
        parent_node_id: { type: "string", description: "父节点 ID（可选）" }
      },
      required: ["space_id"]
    }
  },
  // ── 开发者文档 devdoc ─────────────────────────────────────────────────────────
  {
    name: "dingtalk_devdoc_article_search",
    description: "搜索钉钉开放平台开发者文档",
    inputSchema: {
      type: "object",
      properties: {
        keyword: { type: "string", description: "搜索关键词" }
      },
      required: ["keyword"]
    }
  },
  {
    name: "dingtalk_devdoc_error_diagnose",
    description: "通过 requestId、错误码或错误描述排查钉钉开放平台 API 调用错误",
    inputSchema: {
      type: "object",
      properties: {
        request_id: { type: "string", description: "requestId 或 traceId" },
        error_code: { type: "string", description: "错误码（可选）" },
        message: { type: "string", description: "错误描述（可选）" }
      }
    }
  },
  // ── AI 搜问 aisearch ──────────────────────────────────────────────────────────
  {
    name: "dingtalk_aisearch_person",
    description: "企业人员多维搜索（姓名/部门/职位/职责/上下级/手机号/工号）",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "自然语言描述，如：技术部负责前端的同事" }
      },
      required: ["query"]
    }
  },
  // ── Schema 自省 ───────────────────────────────────────────────────────────────
  {
    name: "dingtalk_schema_discover",
    description: "列出 dws 所有可用产品和工具数量（schema 自省）",
    inputSchema: { type: "object", properties: {} }
  }
];

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

// ─── Request handler ──────────────────────────────────────────────────────────
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  try {
    switch (name) {
      // ── 通讯录 ─────────────────────────────────────────────────────────────
      case "dingtalk_contact_user_search":
        return await run(["contact", "user", "search", "--query", args.query, "--yes"]);

      case "dingtalk_contact_user_get": {
        const cmd = ["contact", "user", "get", "--yes"];
        for (const id of args.user_ids.split(",")) cmd.push("--user-id", id.trim());
        return await run(cmd);
      }

      case "dingtalk_contact_user_get_self":
        return await run(["contact", "user", "get-self", "--yes"]);

      case "dingtalk_contact_user_search_mobile":
        return await run(["contact", "user", "search-mobile", "--mobile", args.mobile, "--yes"]);

      case "dingtalk_contact_dept_search":
        return await run(["contact", "dept", "search", "--keyword", args.keyword, "--yes"]);

      case "dingtalk_contact_dept_list_members":
        return await run(["contact", "dept", "list-members", "--dept-id", args.dept_id, "--yes"]);

      // ── 群聊 ───────────────────────────────────────────────────────────────
      case "dingtalk_chat_send_message": {
        const { group_id, user_id, open_dingtalk_id, title, text } = args;
        if (!group_id && !user_id && !open_dingtalk_id)
          return err("需要提供 group_id、user_id 或 open_dingtalk_id 之一");
        const cmd = ["chat", "message", "send", "--text", text, "--yes"];
        if (group_id) cmd.push("--group", group_id);
        else if (user_id) cmd.push("--user", user_id);
        else cmd.push("--open-dingtalk-id", open_dingtalk_id);
        if (title) cmd.push("--title", title);
        return await run(cmd);
      }

      case "dingtalk_chat_send_by_bot": {
        const { robot_code, group_id, users, title, text } = args;
        if (!group_id && !users)
          return err("需要提供 group_id（群聊）或 users（单聊）之一");
        const cmd = ["chat", "message", "send-by-bot",
          "--robot-code", robot_code, "--title", title, "--text", text, "--yes"];
        if (group_id) cmd.push("--group", group_id);
        else cmd.push("--users", users);
        return await run(cmd);
      }

      case "dingtalk_chat_send_by_webhook": {
        const { token, title, text, at_all, at_users } = args;
        const cmd = ["chat", "message", "send-by-webhook",
          "--token", token, "--title", title, "--text", text, "--yes"];
        if (at_all) cmd.push("--at-all");
        if (at_users) cmd.push("--at-users", at_users);
        return await run(cmd);
      }

      case "dingtalk_chat_message_list": {
        const cmd = ["chat", "message", "list", "--group", args.group_id, "--yes"];
        if (args.limit) cmd.push("--limit", String(args.limit));
        return await run(cmd);
      }

      case "dingtalk_chat_message_list_all": {
        const cmd = ["chat", "message", "list-all",
          "--start", args.start, "--end", args.end, "--yes"];
        if (args.limit) cmd.push("--limit", String(args.limit));
        return await run(cmd);
      }

      case "dingtalk_chat_message_search": {
        const cmd = ["chat", "message", "search",
          "--query", args.query, "--start", args.start, "--end", args.end, "--yes"];
        if (args.group_id) cmd.push("--group", args.group_id);
        if (args.limit) cmd.push("--limit", String(args.limit));
        return await run(cmd);
      }

      case "dingtalk_chat_message_list_mentions": {
        const cmd = ["chat", "message", "list-mentions",
          "--start", args.start, "--end", args.end, "--yes"];
        if (args.group_id) cmd.push("--group", args.group_id);
        if (args.limit) cmd.push("--limit", String(args.limit));
        return await run(cmd);
      }

      case "dingtalk_chat_message_list_unread":
        return await run(["chat", "message", "list-unread-conversations", "--yes"]);

      case "dingtalk_chat_group_create":
        return await run(["chat", "group", "create",
          "--name", args.name, "--users", args.users, "--yes"]);

      case "dingtalk_chat_group_members":
        return await run(["chat", "group", "members", "list", "--id", args.id, "--yes"]);

      case "dingtalk_chat_group_members_add":
        return await run(["chat", "group", "members", "add",
          "--id", args.id, "--users", args.users, "--yes"]);

      case "dingtalk_chat_search":
        return await run(["chat", "search", "--query", args.query, "--yes"]);

      // ── 日历 ───────────────────────────────────────────────────────────────
      case "dingtalk_calendar_event_list": {
        const cmd = ["calendar", "event", "list", "--yes"];
        if (args.start_time) cmd.push("--start-time", args.start_time);
        if (args.end_time) cmd.push("--end-time", args.end_time);
        return await run(cmd);
      }

      case "dingtalk_calendar_event_create": {
        const cmd = ["calendar", "event", "create",
          "--summary", args.summary,
          "--start-time", args.start_time,
          "--end-time", args.end_time, "--yes"];
        if (args.description) cmd.push("--description", args.description);
        if (args.attendees) {
          for (const id of args.attendees.split(",")) cmd.push("--attendee", id.trim());
        }
        return await run(cmd);
      }

      case "dingtalk_calendar_event_get":
        return await run(["calendar", "event", "get", "--event-id", args.event_id, "--yes"]);

      case "dingtalk_calendar_event_update": {
        const cmd = ["calendar", "event", "update", "--event-id", args.event_id, "--yes"];
        if (args.summary) cmd.push("--summary", args.summary);
        if (args.start_time) cmd.push("--start-time", args.start_time);
        if (args.end_time) cmd.push("--end-time", args.end_time);
        if (args.description) cmd.push("--description", args.description);
        return await run(cmd);
      }

      case "dingtalk_calendar_event_delete":
        return await run(["calendar", "event", "delete", "--event-id", args.event_id, "--yes"]);

      case "dingtalk_calendar_busy_search": {
        const cmd = ["calendar", "busy", "search",
          "--start-time", args.start_time, "--end-time", args.end_time, "--yes"];
        for (const id of args.user_ids.split(",")) cmd.push("--user-id", id.trim());
        return await run(cmd);
      }

      case "dingtalk_calendar_event_suggest": {
        const cmd = ["calendar", "event", "suggest",
          "--duration", String(args.duration_minutes), "--yes"];
        for (const id of args.attendees.split(",")) cmd.push("--attendee", id.trim());
        if (args.start_time) cmd.push("--start-time", args.start_time);
        if (args.end_time) cmd.push("--end-time", args.end_time);
        return await run(cmd);
      }

      // ── 待办 ───────────────────────────────────────────────────────────────
      case "dingtalk_todo_task_list": {
        const cmd = ["todo", "task", "list", "--yes"];
        if (typeof args.done === "boolean") cmd.push("--done", String(args.done));
        return await run(cmd);
      }

      case "dingtalk_todo_task_create": {
        const cmd = ["todo", "task", "create", "--title", args.title, "--yes"];
        if (args.due_time) cmd.push("--due-time", args.due_time);
        if (args.description) cmd.push("--description", args.description);
        if (args.executors) {
          for (const id of args.executors.split(",")) cmd.push("--executors", id.trim());
        }
        return await run(cmd);
      }

      case "dingtalk_todo_task_get":
        return await run(["todo", "task", "get", "--task-id", args.task_id, "--yes"]);

      case "dingtalk_todo_task_update": {
        const cmd = ["todo", "task", "update", "--task-id", args.task_id, "--yes"];
        if (args.title) cmd.push("--title", args.title);
        if (args.due_time) cmd.push("--due-time", args.due_time);
        if (args.description) cmd.push("--description", args.description);
        return await run(cmd);
      }

      case "dingtalk_todo_task_done":
        return await run(["todo", "task", "done",
          "--task-id", args.task_id, "--done", String(args.done !== false), "--yes"]);

      case "dingtalk_todo_task_delete":
        return await run(["todo", "task", "delete", "--task-id", args.task_id, "--yes"]);

      // ── 审批 ───────────────────────────────────────────────────────────────
      case "dingtalk_oa_approval_list_pending":
        return await run(["oa", "approval", "list-pending", "--yes"]);

      case "dingtalk_oa_approval_list_initiated":
        return await run(["oa", "approval", "list-initiated", "--yes"]);

      case "dingtalk_oa_approval_detail":
        return await run(["oa", "approval", "detail",
          "--instance-id", args.instance_id, "--yes"]);

      case "dingtalk_oa_approval_approve": {
        const cmd = ["oa", "approval", "approve",
          "--instance-id", args.instance_id, "--task-id", args.task_id, "--yes"];
        if (args.remark) cmd.push("--remark", args.remark);
        return await run(cmd);
      }

      case "dingtalk_oa_approval_reject": {
        const cmd = ["oa", "approval", "reject",
          "--instance-id", args.instance_id, "--task-id", args.task_id, "--yes"];
        if (args.remark) cmd.push("--remark", args.remark);
        return await run(cmd);
      }

      case "dingtalk_oa_approval_tasks":
        return await run(["oa", "approval", "tasks", "--yes"]);

      // ── 考勤 ───────────────────────────────────────────────────────────────
      case "dingtalk_attendance_record_get": {
        const cmd = ["attendance", "record", "get",
          "--start-date", args.start_date, "--end-date", args.end_date, "--yes"];
        if (args.user_id) cmd.push("--user-id", args.user_id);
        return await run(cmd);
      }

      case "dingtalk_attendance_summary": {
        const cmd = ["attendance", "summary", "--yes"];
        if (args.user_id) cmd.push("--user-id", args.user_id);
        if (args.year_month) cmd.push("--year-month", args.year_month);
        return await run(cmd);
      }

      // ── DING ───────────────────────────────────────────────────────────────
      case "dingtalk_ding_message_send": {
        const cmd = ["ding", "message", "send",
          "--users", args.users, "--content", args.content, "--yes"];
        if (args.type) cmd.push("--type", String(args.type));
        if (args.robot_code) cmd.push("--robot-code", args.robot_code);
        return await run(cmd);
      }

      // ── 日志 ───────────────────────────────────────────────────────────────
      case "dingtalk_report_template_list":
        return await run(["report", "template", "list", "--yes"]);

      case "dingtalk_report_template_detail":
        return await run(["report", "template", "detail",
          "--name", args.template_name, "--yes"]);

      case "dingtalk_report_create":
        return await run(["report", "create",
          "--template-name", args.template_name,
          "--contents", args.contents, "--yes"]);

      case "dingtalk_report_list": {
        const cmd = ["report", "list", "--yes"];
        if (args.count) cmd.push("--count", String(args.count));
        return await run(cmd);
      }

      case "dingtalk_report_sent": {
        const cmd = ["report", "sent", "--yes"];
        if (args.count) cmd.push("--count", String(args.count));
        return await run(cmd);
      }

      // ── AI 表格 ─────────────────────────────────────────────────────────────
      case "dingtalk_aitable_base_list":
        return await run(["aitable", "base", "list", "--yes"]);

      case "dingtalk_aitable_base_search":
        return await run(["aitable", "base", "search", "--keyword", args.keyword, "--yes"]);

      case "dingtalk_aitable_base_create":
        return await run(["aitable", "base", "create", "--name", args.name, "--yes"]);

      case "dingtalk_aitable_table_get":
        return await run(["aitable", "table", "get", "--base-id", args.base_id, "--yes"]);

      case "dingtalk_aitable_record_query": {
        const cmd = ["aitable", "record", "query",
          "--base-id", args.base_id, "--table-id", args.table_id, "--yes"];
        if (args.filter) cmd.push("--filter", args.filter);
        if (args.sort) cmd.push("--sort", args.sort);
        if (args.limit) cmd.push("--limit", String(args.limit));
        return await run(cmd);
      }

      case "dingtalk_aitable_record_create":
        return await run(["aitable", "record", "create",
          "--base-id", args.base_id, "--table-id", args.table_id,
          "--records", args.records, "--yes"]);

      case "dingtalk_aitable_record_update":
        return await run(["aitable", "record", "update",
          "--base-id", args.base_id, "--table-id", args.table_id,
          "--records", args.records, "--yes"]);

      case "dingtalk_aitable_record_delete": {
        const cmd = ["aitable", "record", "delete",
          "--base-id", args.base_id, "--table-id", args.table_id, "--yes"];
        for (const id of args.record_ids.split(",")) cmd.push("--record-id", id.trim());
        return await run(cmd);
      }

      case "dingtalk_aitable_field_get":
        return await run(["aitable", "field", "get",
          "--base-id", args.base_id, "--table-id", args.table_id, "--yes"]);

      // ── 文档 ───────────────────────────────────────────────────────────────
      case "dingtalk_doc_search":
        return await run(["doc", "search", "--query", args.query, "--yes"]);

      case "dingtalk_doc_list": {
        const cmd = ["doc", "list", "--yes"];
        if (args.parent_id) cmd.push("--parent-id", args.parent_id);
        return await run(cmd);
      }

      case "dingtalk_doc_read":
        return await run(["doc", "read", "--doc-id", args.doc_id, "--yes"]);

      case "dingtalk_doc_create": {
        const cmd = ["doc", "create", "--title", args.title, "--yes"];
        if (args.parent_id) cmd.push("--parent-id", args.parent_id);
        if (args.content) cmd.push("--content", args.content);
        return await run(cmd);
      }

      case "dingtalk_doc_update":
        return await run(["doc", "update",
          "--doc-id", args.doc_id, "--content", args.content, "--yes"]);

      case "dingtalk_doc_info":
        return await run(["doc", "info", "--doc-id", args.doc_id, "--yes"]);

      case "dingtalk_doc_comment_list":
        return await run(["doc", "comment", "list", "--doc-id", args.doc_id, "--yes"]);

      // ── 钉盘 ───────────────────────────────────────────────────────────────
      case "dingtalk_drive_list": {
        const cmd = ["drive", "list", "--yes"];
        if (args.parent_id) cmd.push("--parent-id", args.parent_id);
        return await run(cmd);
      }

      case "dingtalk_drive_info":
        return await run(["drive", "info", "--file-id", args.file_id, "--yes"]);

      case "dingtalk_drive_mkdir": {
        const cmd = ["drive", "mkdir", "--name", args.name, "--yes"];
        if (args.parent_id) cmd.push("--parent-id", args.parent_id);
        return await run(cmd);
      }

      case "dingtalk_drive_download":
        return await run(["drive", "download", "--file-id", args.file_id, "--yes"]);

      // ── AI 听记 ─────────────────────────────────────────────────────────────
      case "dingtalk_minutes_list_mine": {
        const cmd = ["minutes", "list", "mine", "--yes"];
        if (args.keyword) cmd.push("--keyword", args.keyword);
        if (args.count) cmd.push("--count", String(args.count));
        return await run(cmd);
      }

      case "dingtalk_minutes_list_shared":
        return await run(["minutes", "list", "shared", "--yes"]);

      case "dingtalk_minutes_get_info":
        return await run(["minutes", "get", "info", "--minutes-id", args.minutes_id, "--yes"]);

      case "dingtalk_minutes_get_summary":
        return await run(["minutes", "get", "summary", "--minutes-id", args.minutes_id, "--yes"]);

      case "dingtalk_minutes_get_todos":
        return await run(["minutes", "get", "todos", "--minutes-id", args.minutes_id, "--yes"]);

      case "dingtalk_minutes_get_transcription":
        return await run(["minutes", "get", "transcription", "--minutes-id", args.minutes_id, "--yes"]);

      // ── 邮箱 ───────────────────────────────────────────────────────────────
      case "dingtalk_mail_message_list": {
        const cmd = ["mail", "message", "list", "--query", args.query, "--yes"];
        if (args.count) cmd.push("--count", String(args.count));
        return await run(cmd);
      }

      case "dingtalk_mail_message_send": {
        const cmd = ["mail", "message", "send",
          "--to", args.to, "--subject", args.subject, "--body", args.body, "--yes"];
        if (args.cc) cmd.push("--cc", args.cc);
        return await run(cmd);
      }

      // ── 在线电子表格 ────────────────────────────────────────────────────────
      case "dingtalk_sheet_read":
        return await run(["sheet", "read", "--sheet-id", args.sheet_id,
          "--range", args.range, "--yes"]);

      case "dingtalk_sheet_update":
        return await run(["sheet", "update", "--sheet-id", args.sheet_id,
          "--range", args.range, "--values", args.values, "--yes"]);

      case "dingtalk_sheet_append":
        return await run(["sheet", "append", "--sheet-id", args.sheet_id,
          "--range", args.range, "--values", args.values, "--yes"]);

      // ── 知识库 ─────────────────────────────────────────────────────────────
      case "dingtalk_wiki_space_list":
        return await run(["wiki", "space", "list", "--yes"]);

      case "dingtalk_wiki_space_search":
        return await run(["wiki", "space", "search", "--keyword", args.keyword, "--yes"]);

      case "dingtalk_wiki_node_list": {
        const cmd = ["wiki", "node", "list", "--space-id", args.space_id, "--yes"];
        if (args.parent_node_id) cmd.push("--parent-node-id", args.parent_node_id);
        return await run(cmd);
      }

      // ── 开发者文档 ──────────────────────────────────────────────────────────
      case "dingtalk_devdoc_article_search":
        return await run(["devdoc", "article", "search", "--keyword", args.keyword, "--yes"]);

      case "dingtalk_devdoc_error_diagnose": {
        const cmd = ["devdoc", "error", "diagnose", "--yes"];
        if (args.request_id) cmd.push("--request-id", args.request_id);
        if (args.error_code) cmd.push("--error-code", args.error_code);
        if (args.message) cmd.push("--message", args.message);
        return await run(cmd);
      }

      // ── AI 搜问 ─────────────────────────────────────────────────────────────
      case "dingtalk_aisearch_person":
        return await run(["aisearch", "person", "--query", args.query, "--yes"]);

      // ── Schema 自省 ─────────────────────────────────────────────────────────
      case "dingtalk_schema_discover":
        return await run(["schema", "--yes"]);

      default:
        return err(`未知工具: ${name}`);
    }
  } catch (e) {
    return err(`执行失败: ${e.message}\n${e.stderr || ""}`);
  }
});

async function run(cmdArgs) {
  const { stdout, stderr } = await execFileAsync("dws", cmdArgs, {
    timeout: 60000,
    maxBuffer: 1024 * 1024 * 5
  });
  return { content: [{ type: "text", text: stdout || stderr }] };
}

function err(msg) {
  return { content: [{ type: "text", text: msg }] };
}

const transport = new StdioServerTransport();
await server.connect(transport);
