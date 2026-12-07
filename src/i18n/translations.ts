export type AppLanguage = 'en' | 'dv';

export const THODDOO_IDENTITY = {
  englishName: 'AA. Thoddoo Council',
  dhivehiName: 'އަރިއަތޮޅު އުތުރުބުރީ ތޮއްޑޫ ކައުންސިލް',
  subtitleEn: 'Inventory & Asset Management Office',
  subtitleDv: 'އިންވެންޓްރީ އަދި މުދާ ބެލެހެއްޓުމުގެ ނިޒާމު',
  website: 'thoddoo.gov.mv',
  websiteUrl: 'https://thoddoo.gov.mv/',
  email: 'info@thoddoo.gov.mv',
  phone: '6660537',
  address: 'Thoddoo Council Building, Orchid Magu, Thoddoo.',
  addressDv: 'ތޮއްޑޫ ކައުންސިލް އިދާރާ، އޯކިޑް މަގު، ތޮއްޑޫ.',
} as const;

export type TranslationKey =
  // Common & Language
  | 'lang.english'
  | 'lang.dhivehi'
  | 'lang.switchToDv'
  | 'lang.switchToEn'
  | 'common.home'
  | 'common.save'
  | 'common.cancel'
  | 'common.confirm'
  | 'common.close'
  | 'common.done'
  | 'common.open'
  | 'common.print'
  | 'common.export'
  | 'common.columns'
  | 'common.search'
  | 'common.dismiss'
  | 'common.processing'
  | 'common.viewAll'
  | 'common.all'
  | 'common.lightMode'
  | 'common.darkMode'
  | 'common.signOut'
  | 'common.myProfile'
  | 'common.changePassword'
  | 'common.helpGuide'
  // Statuses
  | 'status.inStock'
  | 'status.lowStock'
  | 'status.outOfStock'
  | 'status.archived'
  | 'status.pending'
  | 'status.approved'
  | 'status.ordered'
  | 'status.received'
  | 'status.cancelled'
  // Navigation Groups & Items
  | 'nav.group.overview'
  | 'nav.group.inventory'
  | 'nav.group.procurement'
  | 'nav.group.reports'
  | 'nav.group.administration'
  | 'nav.dashboard'
  | 'nav.inventory'
  | 'nav.stockIn'
  | 'nav.stockOut'
  | 'nav.requests'
  | 'nav.suppliers'
  | 'nav.stockCount'
  | 'nav.reports'
  | 'nav.users'
  | 'nav.permissions'
  | 'nav.settings'
  | 'nav.auditLog'
  | 'nav.itemDetails'
  // Top bar & Shell
  | 'shell.searchPlaceholder'
  | 'shell.cmdPlaceholder'
  | 'shell.cmdNavTitle'
  | 'shell.cmdItemsTitle'
  | 'shell.cmdNoItems'
  | 'shell.notifications'
  | 'shell.unread'
  | 'shell.noNotifications'
  | 'shell.markRead'
  | 'shell.collapseSidebar'
  | 'shell.expandSidebar'
  | 'shell.footerSystem'
  | 'shell.sessionExpiring'
  | 'shell.staySignedIn'
  | 'shell.signOutNow'
  // Login Page
  | 'login.portalTag'
  | 'login.systemHeading'
  | 'login.systemDesc'
  | 'login.highlight1Title'
  | 'login.highlight1Desc'
  | 'login.highlight2Title'
  | 'login.highlight2Desc'
  | 'login.highlight3Title'
  | 'login.highlight3Desc'
  | 'login.cardTitle'
  | 'login.cardSubtitle'
  | 'login.emailLabel'
  | 'login.passwordLabel'
  | 'login.passwordPlaceholder'
  | 'login.forgotPassword'
  | 'login.signInButton'
  | 'login.signingIn'
  | 'login.orContinue'
  | 'login.googleSignIn'
  | 'login.authorizedOnly'
  | 'login.resetTitle'
  | 'login.resetDesc'
  | 'login.sendReset'
  | 'login.sendingReset'
  | 'login.backToLogin'
  // Dashboard
  | 'dash.welcomeBanner'
  | 'dash.welcomeSubtitle'
  | 'dash.moreActions'
  | 'dash.action.addItem'
  | 'dash.action.receiveStock'
  | 'dash.action.issueStock'
  | 'dash.action.newRequest'
  | 'dash.action.purchaseOrders'
  | 'dash.action.viewReports'
  | 'dash.action.browseCatalogue'
  | 'dash.kpi.activeItems'
  | 'dash.kpi.totalValue'
  | 'dash.kpi.lowStock'
  | 'dash.kpi.outOfStock'
  | 'dash.kpi.pendingRequests'
  | 'dash.kpi.pendingPOs'
  | 'dash.kpi.expiring'
  | 'dash.chart.stockFlow'
  | 'dash.chart.stockFlowSub'
  | 'dash.chart.byCategory'
  | 'dash.chart.byCategorySub'
  | 'dash.chart.topUsed'
  | 'dash.chart.topUsedSub'
  | 'dash.chart.byDepartment'
  | 'dash.chart.byDepartmentSub'
  | 'dash.chart.monthlyProcurement'
  | 'dash.chart.monthlyProcurementSub'
  | 'dash.panel.lowStockAlerts'
  | 'dash.panel.lowStockAlertsSub'
  | 'dash.panel.recentMovements'
  | 'dash.panel.recentMovementsSub'
  | 'dash.panel.pendingApprovals'
  | 'dash.panel.pendingApprovalsSub'
  | 'dash.panel.recentAudit'
  | 'dash.panel.recentAuditSub'
  | 'dash.panel.recentPOs'
  | 'dash.panel.recentPOsSub'
  // Stock operations
  | 'stock.resultingBalance'
  | 'stock.insufficientWarning'
  | 'stock.printReceipt'
  | 'stock.confirmReceiptTitle'
  | 'stock.confirmIssueTitle'
  // Data Window & Sync Controls
  | 'window.dataRange'
  | 'window.last90d'
  | 'window.last1y'
  | 'window.allTime'
  | 'window.loadMore'
  | 'window.loadingMore'
  | 'window.last12mLabel'
  | 'window.allDatesLabel'
  | 'window.showOlder'
  | 'window.recentOnly'
  | 'window.partialSyncError';

export const TRANSLATIONS: Record<AppLanguage, Record<TranslationKey, string>> = {
  en: {
    'lang.english': 'English',
    'lang.dhivehi': 'ދިވެހި',
    'lang.switchToDv': 'ދިވެހި',
    'lang.switchToEn': 'English',
    'common.home': 'Home',
    'common.save': 'Save',
    'common.cancel': 'Cancel',
    'common.confirm': 'Confirm',
    'common.close': 'Close',
    'common.done': 'Done',
    'common.open': 'Open',
    'common.print': 'Print',
    'common.export': 'Export',
    'common.columns': 'Columns',
    'common.search': 'Search',
    'common.dismiss': 'Dismiss',
    'common.processing': 'Processing...',
    'common.viewAll': 'View All',
    'common.all': 'All',
    'common.lightMode': 'Light Mode',
    'common.darkMode': 'Dark Mode',
    'common.signOut': 'Sign Out',
    'common.myProfile': 'My Profile',
    'common.changePassword': 'Change Password',
    'common.helpGuide': 'Role Help Guide',

    'status.inStock': 'In Stock',
    'status.lowStock': 'Low Stock',
    'status.outOfStock': 'Out of Stock',
    'status.archived': 'Archived',
    'status.pending': 'Pending',
    'status.approved': 'Approved',
    'status.ordered': 'Ordered',
    'status.received': 'Received',
    'status.cancelled': 'Cancelled',

    'nav.group.overview': 'Overview',
    'nav.group.inventory': 'Inventory',
    'nav.group.procurement': 'Procurement',
    'nav.group.reports': 'Reports',
    'nav.group.administration': 'Administration',
    'nav.dashboard': 'Executive Dashboard',
    'nav.inventory': 'Inventory Catalogue',
    'nav.stockIn': 'Stock Receiving',
    'nav.stockOut': 'Stock Issuing',
    'nav.requests': 'Stock Requests',
    'nav.suppliers': 'Purchase Orders & Suppliers',
    'nav.stockCount': 'Stock Count & Transfers',
    'nav.reports': 'Reports & Analytics',
    'nav.users': 'Users',
    'nav.permissions': 'Roles & Permissions',
    'nav.settings': 'System Settings',
    'nav.auditLog': 'Audit Logs',
    'nav.itemDetails': 'Item Details',

    'shell.searchPlaceholder': 'Search items, codes, locations, or pages...',
    'shell.cmdPlaceholder': 'Search inventory items, codes, locations, or jump to a page...',
    'shell.cmdNavTitle': 'Navigation',
    'shell.cmdItemsTitle': 'Inventory Items',
    'shell.cmdNoItems': 'No matching inventory records found.',
    'shell.notifications': 'Notifications',
    'shell.unread': 'unread',
    'shell.noNotifications': 'No notifications right now.',
    'shell.markRead': 'Mark as read',
    'shell.collapseSidebar': 'Collapse sidebar',
    'shell.expandSidebar': 'Expand sidebar',
    'shell.footerSystem': 'AA. Thoddoo Council Inventory & Asset Management',
    'shell.sessionExpiring': 'Session Expiring Soon',
    'shell.staySignedIn': 'Stay Signed In',
    'shell.signOutNow': 'Sign Out Now',

    'login.portalTag': 'Official Internal Administration Portal',
    'login.systemHeading': 'Council Inventory & Asset Management',
    'login.systemDesc':
      'Centralized store control, departmental requisition workflows, procurement tracking, and permanent audit records for AA. Thoddoo Council.',
    'login.highlight1Title': 'Inventory & Asset Control',
    'login.highlight1Desc': 'Real-time store balances, reorder alerts, and item ledger traceability.',
    'login.highlight2Title': 'Procurement & Stock Management',
    'login.highlight2Desc': 'Vendor directory, purchase order approvals, and verified stock receipts.',
    'login.highlight3Title': 'Accountability & Audit Records',
    'login.highlight3Desc': 'Role-gated financial visibility, dual-custody vouchers, and permanent logs.',
    'login.cardTitle': 'Sign in to your account',
    'login.cardSubtitle': 'Enter your official AA. Thoddoo Council credentials to continue.',
    'login.emailLabel': 'Official Email Address',
    'login.passwordLabel': 'Password',
    'login.passwordPlaceholder': 'Enter your password',
    'login.forgotPassword': 'Forgot password?',
    'login.signInButton': 'Sign In',
    'login.signingIn': 'Signing In...',
    'login.orContinue': 'or continue with',
    'login.googleSignIn': 'Sign In with Google',
    'login.authorizedOnly': 'Authorised AA. Thoddoo Council staff only',
    'login.resetTitle': 'Reset Password',
    'login.resetDesc': 'Enter your registered council email address to receive a reset link.',
    'login.sendReset': 'Send Password Reset Link',
    'login.sendingReset': 'Sending Reset Link...',
    'login.backToLogin': 'Back to Sign In',

    'dash.welcomeBanner': 'Welcome to AA. Thoddoo Council Inventory',
    'dash.welcomeSubtitle': 'Operational store balances, approvals, and procurement status',
    'dash.moreActions': 'More actions',
    'dash.action.addItem': 'Add Item',
    'dash.action.receiveStock': 'Receive Stock',
    'dash.action.issueStock': 'Issue Stock',
    'dash.action.newRequest': 'Create Stock Request',
    'dash.action.purchaseOrders': 'Purchase Orders',
    'dash.action.viewReports': 'View Reports',
    'dash.action.browseCatalogue': 'Browse Catalogue',
    'dash.kpi.activeItems': 'Total Active Items',
    'dash.kpi.totalValue': 'Total Inventory Value',
    'dash.kpi.lowStock': 'Low Stock Items',
    'dash.kpi.outOfStock': 'Out-of-Stock Items',
    'dash.kpi.pendingRequests': 'Pending Stock Requests',
    'dash.kpi.pendingPOs': 'Pending Purchase Orders',
    'dash.kpi.expiring': 'Expiring Soon',
    'dash.chart.stockFlow': 'Stock Received vs Stock Issued',
    'dash.chart.stockFlowSub': 'Units received and issued over the last 6 months',
    'dash.chart.byCategory': 'Inventory by Category',
    'dash.chart.byCategorySub': 'Active items distributed across council categories',
    'dash.chart.topUsed': 'Top Consumed Items',
    'dash.chart.topUsedSub': 'Highest cumulative outbound issuance volume',
    'dash.chart.byDepartment': 'Inventory Issued by Department',
    'dash.chart.byDepartmentSub': 'Units issued across AA. Thoddoo Council departments',
    'dash.chart.monthlyProcurement': 'Monthly Procurement Activity',
    'dash.chart.monthlyProcurementSub': 'Purchase orders issued over the last 6 months',
    'dash.panel.lowStockAlerts': 'Low Stock Alerts',
    'dash.panel.lowStockAlertsSub': 'Low-stock, out-of-stock, and expiring items',
    'dash.panel.recentMovements': 'Recent Stock Movements',
    'dash.panel.recentMovementsSub': 'Latest recorded entries across council storerooms',
    'dash.panel.pendingApprovals': 'Pending Approvals',
    'dash.panel.pendingApprovalsSub': 'Stock requisitions awaiting review or authorization',
    'dash.panel.recentAudit': 'Recent Audit Activities',
    'dash.panel.recentAuditSub': 'Latest administrative and operational log entries',
    'dash.panel.recentPOs': 'Recent Purchase Orders',
    'dash.panel.recentPOsSub': 'Latest council vendor orders and delivery status',

    'stock.resultingBalance': 'Resulting Stock Balance',
    'stock.insufficientWarning': 'Insufficient stock balance for one or more lines.',
    'stock.printReceipt': 'Print Transaction Receipt',
    'stock.confirmReceiptTitle': 'Confirm Stock Receipt Posting',
    'stock.confirmIssueTitle': 'Confirm Stock Issuance Voucher',

    'window.dataRange': 'Data window',
    'window.last90d': 'Last 90 days',
    'window.last1y': 'Last 1 year',
    'window.allTime': 'All time',
    'window.loadMore': 'Load more',
    'window.loadingMore': 'Loading older records...',
    'window.last12mLabel': 'Showing last 12 months',
    'window.allDatesLabel': 'Showing all dates',
    'window.showOlder': 'Show older records',
    'window.recentOnly': 'Last 12 months only',
    'window.partialSyncError': 'Some data sections could not be loaded:',
  },
  dv: {
    'lang.english': 'English',
    'lang.dhivehi': 'ދިވެހި',
    'lang.switchToDv': 'ދިވެހި',
    'lang.switchToEn': 'English',
    'common.home': 'މައި ސަފުހާ',
    'common.save': 'ރައްކާކުރޭ',
    'common.cancel': 'ކެންސަލް',
    'common.confirm': 'ޔަޤީންކުރޭ',
    'common.close': 'ލައްޕާ',
    'common.done': 'ނިމުނީ',
    'common.open': 'ހުޅުވާ',
    'common.print': 'ޕްރިންޓް',
    'common.export': 'އެކްސްޕޯޓް',
    'common.columns': 'ކޮލަމްތައް',
    'common.search': 'ހޯދާ',
    'common.dismiss': 'ފޮހެލާ',
    'common.processing': 'ކުރިއަށްދަނީ...',
    'common.viewAll': 'ހުރިހާ އެއްޗެއް',
    'common.all': 'ހުރިހާ',
    'common.lightMode': 'ދުވާލު މޯޑު',
    'common.darkMode': 'ރޭގަނޑު މޯޑު',
    'common.signOut': 'ނުކުމޭ',
    'common.myProfile': 'މަގޭ ޕްރޮފައިލް',
    'common.changePassword': 'ޕާސްވޯޑު ބަދަލުކުރޭ',
    'common.helpGuide': 'ބޭނުންކުރުމުގެ ގައިޑު',

    'status.inStock': 'ސްޓޮކުގައި އެބަހުރި',
    'status.lowStock': 'ސްޓޮކު މަދު',
    'status.outOfStock': 'ސްޓޮކު ހުސްވެފައި',
    'status.archived': 'އާކައިވްކޮށްފައި',
    'status.pending': 'އިންތިޒާރުގައި',
    'status.approved': 'ހުއްދަދެވިފައި',
    'status.ordered': 'އޯޑަރުކޮށްފައި',
    'status.received': 'ލިބިފައި',
    'status.cancelled': 'ކެންސަލްކޮށްފައި',

    'nav.group.overview': 'ޚުލާޞާ',
    'nav.group.inventory': 'އިންވެންޓްރީ',
    'nav.group.procurement': 'ޕްރޮކިއުމަންޓް',
    'nav.group.reports': 'ރިޕޯޓުތައް',
    'nav.group.administration': 'އިދާރީ ހިންގުން',
    'nav.dashboard': 'ޑޭޝްބޯޑު',
    'nav.inventory': 'އިންވެންޓްރީ ކެޓަލޮގް',
    'nav.stockIn': 'ސްޓޮކު ލިބުން (ސްޓޮކް އިން)',
    'nav.stockOut': 'ސްޓޮކު ދޫކުރުން (ސްޓޮކް އައުޓް)',
    'nav.requests': 'ސްޓޮކް ރިކުއެސްޓު',
    'nav.suppliers': 'ޕާޗޭސް އޯޑަރު އަދި ސަޕްލަޔަރުން',
    'nav.stockCount': 'ސްޓޮކް ގުނުން އަދި ބަދަލުކުރުން',
    'nav.reports': 'ރިޕޯޓުތައް',
    'nav.users': 'މުވައްޒަފުން',
    'nav.permissions': 'ރޯލު އަދި ހުއްދަތައް',
    'nav.settings': 'ސިސްޓަމް ސެޓިންގްސް',
    'nav.auditLog': 'އޯޑިޓް ލޮގު',
    'nav.itemDetails': 'އައިޓަމްގެ ތަފުޞީލު',

    'shell.searchPlaceholder': 'އައިޓަމް، ކޯޑު، ނުވަތަ ސަފުހާއެއް ހޯދާ...',
    'shell.cmdPlaceholder': 'އައިޓަމް، ކޯޑު، ލޮކޭޝަން ނުވަތަ ސަފުހާއެއް ހޯދާ...',
    'shell.cmdNavTitle': 'ސަފުހާތައް',
    'shell.cmdItemsTitle': 'އިންވެންޓްރީ އައިޓަމްތައް',
    'shell.cmdNoItems': 'ދިމާވާ އެއްވެސް ރެކޯޑެއް ނުފެނުނު.',
    'shell.notifications': 'ނޯޓިފިކޭޝަންތައް',
    'shell.unread': 'ނުކިޔާ',
    'shell.noNotifications': 'މިވަގުތު އެއްވެސް ނޯޓިފިކޭޝަނެއް ނެތް.',
    'shell.markRead': 'ކިޔާފައިވާކަމަށް ފާހަގަކުރޭ',
    'shell.collapseSidebar': 'ސައިޑްބާ ކުޑަކުރޭ',
    'shell.expandSidebar': 'ސައިޑްބާ ބޮޑުކުރޭ',
    'shell.footerSystem': 'ތޮއްޑޫ ކައުންސިލް އިންވެންޓްރީ އަދި މުދާ ބެލެހެއްޓުމުގެ ނިޒާމު',
    'shell.sessionExpiring': 'ސެޝަން ހަމަވާން ކައިރިވެއްޖެ',
    'shell.staySignedIn': 'ލޮގިންވެފައި ހުރޭ',
    'shell.signOutNow': 'މިހާރު ނުކުމޭ',

    'login.portalTag': 'ކައުންސިލްގެ ރަސްމީ އިދާރީ ޕޯޓަލް',
    'login.systemHeading': 'ކައުންސިލް އިންވެންޓްރީ އަދި މުދާ ބެލެހެއްޓުން',
    'login.systemDesc':
      'އަރިއަތޮޅު އުތުރުބުރީ ތޮއްޑޫ ކައުންސިލްގެ ގުދަނާއި މުދަލާއި، ޑިޕާޓްމަންޓް ރިކުއެސްޓުތަކާއި، ޕާޗޭސް އޯޑަރުތައް ހަރުދަނާކަމާއެކު ބެލެހެއްޓުމުގެ ނިޒާމު.',
    'login.highlight1Title': 'އިންވެންޓްރީ އަދި މުދާ ކޮންޓްރޯލް',
    'login.highlight1Desc': 'ވަގުތުން ސްޓޮކް ބާލަންސާއި މަދުވާ ތަކެތީގެ އެލާޓުތައް ބަލާލެވޭ.',
    'login.highlight2Title': 'ޕްރޮކިއުމަންޓް އަދި ސްޓޮކް ހިންގުން',
    'login.highlight2Desc': 'ސަޕްލަޔަރުންނާއި ޕާޗޭސް އޯޑަރުތަކާއި ލިބޭ ތަކެތީގެ ލިޔެކިޔުން.',
    'login.highlight3Title': 'ޖަވާބުދާރީވުމާއި އޯޑިޓް ރެކޯޑު',
    'login.highlight3Desc': 'މަޤާމުގެ ހައިސިއްޔަތުން ދެވޭ ހުއްދަތަކާއި ދާއިމީ އޯޑިޓް ލޮގު.',
    'login.cardTitle': 'އެކައުންޓަށް ލޮގިންވޭ',
    'login.cardSubtitle': 'ކުރިއަށްދިއުމަށް ތޮއްޑޫ ކައުންސިލްގެ ރަސްމީ މަޢުލޫމާތު ޖައްސަވާ.',
    'login.emailLabel': 'ރަސްމީ އީމެއިލް އެޑްރެސް',
    'login.passwordLabel': 'ޕާސްވޯޑު',
    'login.passwordPlaceholder': 'ޕާސްވޯޑު ޖައްސަވާ',
    'login.forgotPassword': 'ޕާސްވޯޑު ހަނދާންނެތުނީ؟',
    'login.signInButton': 'ލޮގިންވޭ',
    'login.signingIn': 'ލޮގިންވަނީ...',
    'login.orContinue': 'ނުވަތަ',
    'login.googleSignIn': 'ގޫގަލް މެދުވެރިކޮށް ލޮގިންވޭ',
    'login.authorizedOnly': 'ހުއްދަ ލިބިފައިވާ ތޮއްޑޫ ކައުންސިލްގެ މުވައްޒަފުންނަށް އެކަނި',
    'login.resetTitle': 'ޕާސްވޯޑު އައުކުރުން',
    'login.resetDesc': 'ޕާސްވޯޑު ރީސެޓް ލިންކް ހޯއްދެވުމަށް ރަޖިސްޓްރީކޮށްފައިވާ އީމެއިލް ޖައްސަވާ.',
    'login.sendReset': 'ރީސެޓް ލިންކް ފޮނުވާ',
    'login.sendingReset': 'ފޮނުވަނީ...',
    'login.backToLogin': 'ލޮގިން ސަފުހާއަށް އެނބުރިދޭ',

    'dash.welcomeBanner': 'ތޮއްޑޫ ކައުންސިލް އިންވެންޓްރީއަށް މަރުޙަބާ',
    'dash.welcomeSubtitle': 'ސްޓޮކް ބާލަންސާއި ހުއްދަތަކާއި ޕްރޮކިއުމަންޓްގެ އެންމެ ފަހުގެ ޙާލަތު',
    'dash.moreActions': 'އިތުރު ކަންކަން',
    'dash.action.addItem': 'އައު އައިޓަމެއް',
    'dash.action.receiveStock': 'ސްޓޮކް ލިބުން',
    'dash.action.issueStock': 'ސްޓޮކް ދޫކުރުން',
    'dash.action.newRequest': 'ރިކުއެސްޓެއް ހެދުން',
    'dash.action.purchaseOrders': 'ޕާޗޭސް އޯޑަރުތައް',
    'dash.action.viewReports': 'ރިޕޯޓުތައް',
    'dash.action.browseCatalogue': 'ކެޓަލޮގް ބަލާލުން',
    'dash.kpi.activeItems': 'ޖުމްލަ އެކްޓިވް އައިޓަމް',
    'dash.kpi.totalValue': 'ސްޓޮކްގެ ޖުމްލަ އަގު',
    'dash.kpi.lowStock': 'ސްޓޮކް މަދު ތަކެތި',
    'dash.kpi.outOfStock': 'ސްޓޮކް ހުސްވެފައި',
    'dash.kpi.pendingRequests': 'ހުއްދައަށް އެދިފައިވާ ރިކުއެސްޓު',
    'dash.kpi.pendingPOs': 'ނުނިމި ހުރި ޕާޗޭސް އޯޑަރު',
    'dash.kpi.expiring': 'މުއްދަތު ހަމަވާން ކައިރި',
    'dash.chart.stockFlow': 'ސްޓޮކް ލިބުނު މިންވަރާއި ދޫކުރެވުނު މިންވަރު',
    'dash.chart.stockFlowSub': 'ފާއިތުވި 6 މަސްދުވަހުގެ ތަފާސްހިސާބު',
    'dash.chart.byCategory': 'ކެޓަގަރީތަކުން އިންވެންޓްރީ',
    'dash.chart.byCategorySub': 'ކައުންސިލްގެ ކެޓަގަރީތަކުގައި ހުރި ތަކެތި',
    'dash.chart.topUsed': 'އެންމެ ގިނައިން ބޭނުންކުރެވޭ ތަކެތި',
    'dash.chart.topUsedSub': 'އެންމެ ގިނައިން ދޫކުރެވިފައިވާ ތަކެތި',
    'dash.chart.byDepartment': 'ޑިޕާޓްމަންޓްތަކަށް ދޫކުރެވުނު މިންވަރު',
    'dash.chart.byDepartmentSub': 'ތޮއްޑޫ ކައުންސިލްގެ ޑިޕާޓްމަންޓްތަކުގެ ޖުމްލަ',
    'dash.chart.monthlyProcurement': 'މަހުން މަހަށް ޕްރޮކިއުމަންޓް ހަރަކާތް',
    'dash.chart.monthlyProcurementSub': 'ފާއިތުވި 6 މަސްދުވަހު ހެދުނު ޕާޗޭސް އޯޑަރުތައް',
    'dash.panel.lowStockAlerts': 'ސްޓޮކް މަދު އެލާޓުތައް',
    'dash.panel.lowStockAlertsSub': 'މަދުވެފައިވާ، ހުސްވެފައިވާ އަދި މުއްދަތު ހަމަވާ ތަކެތި',
    'dash.panel.recentMovements': 'ފަހުގެ ސްޓޮކް ހަރަކާތްތައް',
    'dash.panel.recentMovementsSub': 'ގުދަނުން ލިބުނު އަދި ދޫކުރެވުނު ފަހުގެ ތަކެތި',
    'dash.panel.pendingApprovals': 'ހުއްދަ ދޭންޖެހޭ ރިކުއެސްޓުތައް',
    'dash.panel.pendingApprovalsSub': 'ބަލާލައި ހުއްދަދިނުމަށް އިންތިޒާރުގައިވާ ރިކުއެސްޓުތައް',
    'dash.panel.recentAudit': 'ފަހުގެ އޯޑިޓް ހަރަކާތްތައް',
    'dash.panel.recentAuditSub': 'ސިސްޓަމުގައި ހިނގާފައިވާ އެންމެ ފަހުގެ ކަންކަން',
    'dash.panel.recentPOs': 'ފަހުގެ ޕާޗޭސް އޯޑަރުތައް',
    'dash.panel.recentPOsSub': 'ސަޕްލަޔަރުންނަށް ފޮނުވި ފަހުގެ އޯޑަރުތަކުގެ ޙާލަތު',

    'stock.resultingBalance': 'ބަދަލަށްފަހު ސްޓޮކް ބާލަންސް',
    'stock.insufficientWarning': 'އެއް ނުވަތަ އެއަށްވުރެ ގިނަ އައިޓަމްގެ ސްޓޮކް މަދު.',
    'stock.printReceipt': 'ޓްރާންސެކްޝަން ރަސީދު ޕްރިންޓްކުރޭ',
    'stock.confirmReceiptTitle': 'ސްޓޮކް ލިބުނުކަން ޔަޤީންކުރުން',
    'stock.confirmIssueTitle': 'ސްޓޮކް ދޫކުރުން ޔަޤީންކުރުން',

    'window.dataRange': 'މުއްދަތު',
    'window.last90d': 'ފާއިތުވި 90 ދުވަސް',
    'window.last1y': 'ފާއިތުވި 1 އަހަރު',
    'window.allTime': 'ހުރިހާ ދުވަހެއް',
    'window.loadMore': 'އިތުރަށް ދައްކާ',
    'window.loadingMore': 'ކުރީގެ ރެކޯޑުތައް ހޯދަނީ...',
    'window.last12mLabel': 'ފެންނަނީ ފާއިތުވި 12 މަސް',
    'window.allDatesLabel': 'ހުރިހާ ތާރީޚެއްގެ ރެކޯޑު',
    'window.showOlder': 'ކުރީގެ ރެކޯޑުތައް ދައްކާ',
    'window.recentOnly': 'ފާއިތުވި 12 މަސް އެކަނި',
    'window.partialSyncError': 'ބައެއް ބައިތަކުގެ މަޢުލޫމާތު ލޯޑުނުކުރެވުނު:',
  },
};
