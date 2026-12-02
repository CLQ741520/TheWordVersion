; ---------------------------------------------------------------------------
; AsyWL 自定义 NSIS 脚本
; electron-builder 26 以 `-INPUTCHARSET UTF8` 编译，本文件为 UTF-8 无 BOM。
;
; 目的：完全替换 electron-builder 默认的进程检测逻辑（_CHECK_APP_RUNNING），
;       解决安装/卸载时提示“应用无法关闭，请手动关闭后重试”的问题。
;
; 背景：
;  - 1.1.x 为 per-user 安装，安装器以普通用户权限运行；AsyWL.exe 若以
;    管理员权限启动，默认逻辑的 taskkill 无法结束它。
;  - 1.2.0 起 perMachine: true，安装器以管理员权限运行，可以结束任意用户
;    与权限级别下的 AsyWL 进程。
;  - 本宏按映像名（而非安装目录）查找进程，因此同样覆盖旧版安装目录之外的实例。
;
; 约束（源自 electron-builder 26 的模板结构）：
;  - 本文件注入在 shared header 中、allowOnlyOneInstallerInstance.nsh 之前，
;    不能依赖之后才定义或 include 的内容，也不可重复 include 模板已包含的文件。
;  - 宏会被插入 installSection.nsh 与 uninstaller.nsh，两者处于不同的 makensis
;    编译过程；所有 Var 必须在本文件顶层声明，宏内不得声明 Var。
;  - 安装器默认启用 -WX（警告即错误），脚本中不得产生 makensis 警告。
; ---------------------------------------------------------------------------

!define ASYWL_LOG_FILE "$TEMP\AsyWL-install.log"

Var AsyWLIsRunning
Var AsyWLExitCode
Var AsyWLAttempt

!macro ASYWL_LOG _text
  FileOpen $9 "${ASYWL_LOG_FILE}" a
  FileWrite $9 "${_text}$\r$\n"
  FileClose $9
!macroend

; 结果：1 = 正在运行，0 = 未运行。
; 不能用 tasklist 的退出码：Windows 11 上“没有匹配任务”也返回 0；
; 因此用 findstr 的退出码（0 = 找到，1 = 未找到）。
; 注意：本宏在 customCheckAppRunning 中被多次展开，必须使用相对跳转而不是命名标签，
; 否则会出现 “label already declared in function”。
!macro ASYWL_IS_RUNNING _result
  nsExec::ExecToStack 'cmd /c tasklist /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | findstr /I /L "${APP_EXECUTABLE_FILENAME}"'
  Pop $AsyWLExitCode
  Pop $0
  StrCpy ${_result} "1"
  StrCmp $AsyWLExitCode "0" +2
  StrCpy ${_result} "0"
!macroend

; 完全替代 electron-builder 的默认实现。
; 流程：检测 -> 优雅关闭（taskkill /T）-> 最多 3 次强制结束（/F /T）
;       -> 仍失败则弹中文提示，允许用户重试或退出。
!macro customCheckAppRunning
  !insertmacro ASYWL_LOG "==== AsyWL 安装器：开始检查 AsyWL 进程 ===="
  StrCpy $AsyWLAttempt 0
  DetailPrint "正在检查 AsyWL 是否在运行…"

  asywl_check:
    !insertmacro ASYWL_IS_RUNNING $AsyWLIsRunning
    StrCmp $AsyWLIsRunning "0" asywl_already_closed

    ${if} ${isUpdated}
      !insertmacro ASYWL_LOG "更新安装：检测到旧版 AsyWL 正在运行，先等待其自行退出"
      Sleep 1500
    ${else}
      !insertmacro ASYWL_LOG "安装：检测到 AsyWL 正在运行，开始关闭"
    ${endif}

    DetailPrint "正在关闭 AsyWL…"
    nsExec::Exec 'taskkill /IM "${APP_EXECUTABLE_FILENAME}" /T'
    Pop $AsyWLExitCode
    Sleep 1500

    !insertmacro ASYWL_IS_RUNNING $AsyWLIsRunning
    StrCmp $AsyWLIsRunning "0" asywl_already_closed

  asywl_kill_loop:
    IntOp $AsyWLAttempt $AsyWLAttempt + 1
    !insertmacro ASYWL_LOG "强制结束 AsyWL 进程（第 $AsyWLAttempt 次）"
    nsExec::Exec 'taskkill /F /T /IM "${APP_EXECUTABLE_FILENAME}"'
    Pop $AsyWLExitCode
    Sleep 1000

    !insertmacro ASYWL_IS_RUNNING $AsyWLIsRunning
    StrCmp $AsyWLIsRunning "0" asywl_already_closed
    IntCmp $AsyWLAttempt 3 asywl_kill_failed asywl_kill_loop asywl_kill_loop

  asywl_kill_failed:
    !insertmacro ASYWL_LOG "无法自动结束 AsyWL 进程，可能以更高权限运行"
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "AsyWL 正在运行，安装程序无法自动关闭它。$\r$\n$\r$\n请尝试：$\r$\n1. 打开任务管理器（Ctrl+Shift+Esc），结束 AsyWL.exe 后点“重试”；$\r$\n2. 或关闭本安装程序，右键安装包选择“以管理员身份运行”。$\r$\n$\r$\n安装日志：$TEMP\AsyWL-install.log" IDRETRY asywl_check IDCANCEL asywl_give_up
  asywl_give_up:
    !insertmacro ASYWL_LOG "用户取消安装：AsyWL 进程仍在运行"
    Quit

  asywl_already_closed:
    !insertmacro ASYWL_LOG "AsyWL 进程已退出，继续安装"
!macroend
