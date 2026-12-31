param(
    [string]$Url = "http://127.0.0.1:3721"
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Icon = [System.Drawing.SystemIcons]::Information
$notify.Text = "AgentCD-CN · 正在读取国产 AI 助手用量..."
$notify.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip

$openItem = New-Object System.Windows.Forms.ToolStripMenuItem("打开 AgentCD-CN 面板")
$openItem.Add_Click({ Start-Process $Url })
$menu.Items.Add($openItem) | Out-Null

$refreshItem = New-Object System.Windows.Forms.ToolStripMenuItem("立即刷新用量")
$refreshItem.Add_Click({ Update-Tooltip })
$menu.Items.Add($refreshItem) | Out-Null

$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) | Out-Null

$exitItem = New-Object System.Windows.Forms.ToolStripMenuItem("退出监控")
$exitItem.Add_Click({
    $notify.Visible = $false
    $notify.Dispose()
    [System.Windows.Forms.Application]::Exit()
})
$menu.Items.Add($exitItem) | Out-Null

$notify.ContextMenuStrip = $menu
$notify.Add_DoubleClick({ Start-Process $Url })

function Format-Tok([double]$n) {
    if ($n -ge 1000000000) { return "{0:N2}B" -f ($n / 1000000000) }
    if ($n -ge 1000000) { return "{0:N2}M" -f ($n / 1000000) }
    if ($n -ge 1000) { return "{0:N1}K" -f ($n / 1000) }
    return [math]::Round($n).ToString()
}

function Update-Tooltip {
    try {
        $snap = Invoke-RestMethod -Uri "$Url/api/snapshot?days=7" -TimeoutSec 4
        $today = Format-Tok $snap.totals.todayTokens.totalTokens
        $total = Format-Tok $snap.totals.tokens.totalTokens
        $quotaNote = ""
        foreach ($s in $snap.sources) {
            if ($s.quotas.Count -gt 0) {
                $q = $s.quotas[0]
                $quotaNote = " | $($q.model): $([math]::Round($q.remainingPercent))%"
                break
            }
        }
        $tip = "AgentCD-CN`n今日: $today | 累计: $total$quotaNote"
        if ($tip.Length -gt 63) { $tip = $tip.Substring(0, 63) }
        $notify.Text = $tip
    } catch {
        $notify.Text = "AgentCD-CN · 等待本地服务..."
    }
}

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 30000
$timer.Add_Tick({ Update-Tooltip })
$timer.Start()
Update-Tooltip

[System.Windows.Forms.Application]::Run()
