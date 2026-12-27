SET XACT_ABORT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    IF OBJECT_ID(N'dbo.CF_FinanceAssets', N'U') IS NULL
        EXEC sys.sp_executesql N'
            CREATE TABLE dbo.CF_FinanceAssets (
                AssetId INT IDENTITY(1,1) NOT NULL
                    CONSTRAINT PK_CF_FinanceAssets PRIMARY KEY,
                ClientId UNIQUEIDENTIFIER NOT NULL
                    CONSTRAINT UQ_CF_FinanceAssets_ClientId UNIQUE,
                OwnerUserId INT NOT NULL,
                HouseholdId INT NULL,
                Name NVARCHAR(200) NOT NULL,
                CategoryId INT NULL,
                CategoryName NVARCHAR(100) NOT NULL,
                PurchasePrice DECIMAL(19,4) NOT NULL,
                CurrentEstimatedValue DECIMAL(19,4) NOT NULL,
                RoomLocation NVARCHAR(200) NULL,
                CategoriesJson NVARCHAR(MAX) NULL,
                CustomCategory NVARCHAR(200) NULL,
                WarrantyExpirationDate DATE NULL,
                IsShared BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceAssets_IsShared DEFAULT 0,
                CreatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceAssets_CreatedAt DEFAULT SYSUTCDATETIME(),
                UpdatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceAssets_UpdatedAt DEFAULT SYSUTCDATETIME(),
                DeletedAt DATETIME2(3) NULL,
                Version ROWVERSION NOT NULL,
                CONSTRAINT FK_CF_FinanceAssets_User
                    FOREIGN KEY (OwnerUserId) REFERENCES dbo.BnkUsers (UserId),
                CONSTRAINT FK_CF_FinanceAssets_Household
                    FOREIGN KEY (HouseholdId) REFERENCES dbo.BnkHouseholds (HouseholdId),
                CONSTRAINT FK_CF_FinanceAssets_Category
                    FOREIGN KEY (CategoryId) REFERENCES dbo.BnkCategories (CategoryId),
                CONSTRAINT CK_CF_FinanceAssets_SharedScope CHECK (
                    (IsShared = 0 AND HouseholdId IS NULL)
                    OR (IsShared = 1 AND HouseholdId IS NOT NULL)
                ),
                CONSTRAINT CK_CF_FinanceAssets_Amounts CHECK (
                    PurchasePrice >= 0 AND CurrentEstimatedValue >= 0
                ),
                CONSTRAINT CK_CF_FinanceAssets_CategoriesJson CHECK (
                    CategoriesJson IS NULL OR ISJSON(CategoriesJson) = 1
                )
            );';

    IF OBJECT_ID(N'dbo.CF_FinanceSubscriptions', N'U') IS NULL
        EXEC sys.sp_executesql N'
            CREATE TABLE dbo.CF_FinanceSubscriptions (
                SubscriptionId INT IDENTITY(1,1) NOT NULL
                    CONSTRAINT PK_CF_FinanceSubscriptions PRIMARY KEY,
                ClientId UNIQUEIDENTIFIER NOT NULL
                    CONSTRAINT UQ_CF_FinanceSubscriptions_ClientId UNIQUE,
                OwnerUserId INT NOT NULL,
                HouseholdId INT NULL,
                Name NVARCHAR(200) NOT NULL,
                Amount DECIMAL(19,4) NOT NULL,
                AmountType VARCHAR(20) NOT NULL
                    CONSTRAINT DF_CF_FinanceSubscriptions_AmountType DEFAULT ''FIXED'',
                Currency CHAR(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceSubscriptions_Currency DEFAULT ''PEN'',
                DueDay TINYINT NOT NULL,
                AccountId INT NOT NULL,
                AccountName NVARCHAR(100) NULL,
                AutoPayment BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceSubscriptions_AutoPayment DEFAULT 0,
                CategoryId INT NULL,
                CategoryName NVARCHAR(200) NULL,
                NextAutomaticDate DATE NULL,
                ReminderEnabled BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceSubscriptions_ReminderEnabled DEFAULT 1,
                ReminderDaysBefore TINYINT NOT NULL
                    CONSTRAINT DF_CF_FinanceSubscriptions_ReminderDays DEFAULT 5,
                IsShared BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceSubscriptions_IsShared DEFAULT 0,
                CreatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceSubscriptions_CreatedAt DEFAULT SYSUTCDATETIME(),
                UpdatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceSubscriptions_UpdatedAt DEFAULT SYSUTCDATETIME(),
                DeletedAt DATETIME2(3) NULL,
                Version ROWVERSION NOT NULL,
                CONSTRAINT FK_CF_FinanceSubscriptions_User
                    FOREIGN KEY (OwnerUserId) REFERENCES dbo.BnkUsers (UserId),
                CONSTRAINT FK_CF_FinanceSubscriptions_Household
                    FOREIGN KEY (HouseholdId) REFERENCES dbo.BnkHouseholds (HouseholdId),
                CONSTRAINT FK_CF_FinanceSubscriptions_Account
                    FOREIGN KEY (AccountId) REFERENCES dbo.CF_FinanceAccounts (AccountId),
                CONSTRAINT FK_CF_FinanceSubscriptions_Category
                    FOREIGN KEY (CategoryId) REFERENCES dbo.BnkCategories (CategoryId),
                CONSTRAINT CK_CF_FinanceSubscriptions_SharedScope CHECK (
                    (IsShared = 0 AND HouseholdId IS NULL)
                    OR (IsShared = 1 AND HouseholdId IS NOT NULL)
                ),
                CONSTRAINT CK_CF_FinanceSubscriptions_Values CHECK (
                    Amount > 0 AND DueDay BETWEEN 1 AND 31
                    AND ReminderDaysBefore <= 30
                    AND AmountType IN (''FIXED'', ''VARIABLE'')
                )
            );';

    IF OBJECT_ID(N'dbo.CF_FinanceSavingsGoals', N'U') IS NULL
        EXEC sys.sp_executesql N'
            CREATE TABLE dbo.CF_FinanceSavingsGoals (
                SavingsGoalId INT IDENTITY(1,1) NOT NULL
                    CONSTRAINT PK_CF_FinanceSavingsGoals PRIMARY KEY,
                ClientId UNIQUEIDENTIFIER NOT NULL
                    CONSTRAINT UQ_CF_FinanceSavingsGoals_ClientId UNIQUE,
                OwnerUserId INT NOT NULL,
                HouseholdId INT NULL,
                Name NVARCHAR(200) NOT NULL,
                TargetAmount DECIMAL(19,4) NOT NULL,
                CurrentSavedAmount DECIMAL(19,4) NOT NULL,
                Currency CHAR(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceSavingsGoals_Currency DEFAULT ''PEN'',
                AccountIdsJson NVARCHAR(MAX) NULL,
                IsShared BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceSavingsGoals_IsShared DEFAULT 0,
                CreatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceSavingsGoals_CreatedAt DEFAULT SYSUTCDATETIME(),
                UpdatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceSavingsGoals_UpdatedAt DEFAULT SYSUTCDATETIME(),
                DeletedAt DATETIME2(3) NULL,
                Version ROWVERSION NOT NULL,
                CONSTRAINT FK_CF_FinanceSavingsGoals_User
                    FOREIGN KEY (OwnerUserId) REFERENCES dbo.BnkUsers (UserId),
                CONSTRAINT FK_CF_FinanceSavingsGoals_Household
                    FOREIGN KEY (HouseholdId) REFERENCES dbo.BnkHouseholds (HouseholdId),
                CONSTRAINT CK_CF_FinanceSavingsGoals_SharedScope CHECK (
                    (IsShared = 0 AND HouseholdId IS NULL)
                    OR (IsShared = 1 AND HouseholdId IS NOT NULL)
                ),
                CONSTRAINT CK_CF_FinanceSavingsGoals_Amounts CHECK (
                    TargetAmount > 0 AND CurrentSavedAmount >= 0
                ),
                CONSTRAINT CK_CF_FinanceSavingsGoals_AccountIdsJson CHECK (
                    AccountIdsJson IS NULL OR ISJSON(AccountIdsJson) = 1
                )
            );';

    IF OBJECT_ID(N'dbo.CF_FinancePersonalDebts', N'U') IS NULL
        EXEC sys.sp_executesql N'
            CREATE TABLE dbo.CF_FinancePersonalDebts (
                PersonalDebtId INT IDENTITY(1,1) NOT NULL
                    CONSTRAINT PK_CF_FinancePersonalDebts PRIMARY KEY,
                ClientId UNIQUEIDENTIFIER NOT NULL
                    CONSTRAINT UQ_CF_FinancePersonalDebts_ClientId UNIQUE,
                OwnerUserId INT NOT NULL,
                Title NVARCHAR(200) NOT NULL,
                Direction NVARCHAR(30) NOT NULL,
                CreditorName NVARCHAR(200) NULL,
                AccountId INT NULL,
                ExpenseTransactionId INT NULL,
                Amount DECIMAL(19,4) NOT NULL,
                PaidAmount DECIMAL(19,4) NOT NULL
                    CONSTRAINT DF_CF_FinancePersonalDebts_PaidAmount DEFAULT 0,
                Currency CHAR(3) NOT NULL
                    CONSTRAINT DF_CF_FinancePersonalDebts_Currency DEFAULT ''PEN'',
                DueDate DATE NULL,
                Note NVARCHAR(1000) NULL,
                Status NVARCHAR(30) NOT NULL
                    CONSTRAINT DF_CF_FinancePersonalDebts_Status DEFAULT ''OPEN'',
                CreatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinancePersonalDebts_CreatedAt DEFAULT SYSUTCDATETIME(),
                UpdatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinancePersonalDebts_UpdatedAt DEFAULT SYSUTCDATETIME(),
                DeletedAt DATETIME2(3) NULL,
                Version ROWVERSION NOT NULL,
                CONSTRAINT FK_CF_FinancePersonalDebts_User
                    FOREIGN KEY (OwnerUserId) REFERENCES dbo.BnkUsers (UserId),
                CONSTRAINT FK_CF_FinancePersonalDebts_Account
                    FOREIGN KEY (AccountId) REFERENCES dbo.CF_FinanceAccounts (AccountId),
                CONSTRAINT FK_CF_FinancePersonalDebts_Expense
                    FOREIGN KEY (ExpenseTransactionId) REFERENCES dbo.CF_FinanceTransactions (TransactionId),
                CONSTRAINT CK_CF_FinancePersonalDebts_Amounts CHECK (
                    Amount > 0 AND PaidAmount >= 0
                )
            );';

    IF OBJECT_ID(N'dbo.CF_FinanceHouseholdExpenseShares', N'U') IS NULL
        EXEC sys.sp_executesql N'
            CREATE TABLE dbo.CF_FinanceHouseholdExpenseShares (
                ExpenseShareId INT IDENTITY(1,1) NOT NULL
                    CONSTRAINT PK_CF_FinanceHouseholdExpenseShares PRIMARY KEY,
                ClientId UNIQUEIDENTIFIER NOT NULL
                    CONSTRAINT UQ_CF_FinanceHouseholdExpenseShares_ClientId UNIQUE,
                OwnerUserId INT NOT NULL,
                HouseholdId INT NOT NULL,
                TransactionId INT NOT NULL,
                MemberId NVARCHAR(64) NOT NULL,
                Amount DECIMAL(19,4) NOT NULL,
                CreatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceHouseholdExpenseShares_CreatedAt DEFAULT SYSUTCDATETIME(),
                UpdatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceHouseholdExpenseShares_UpdatedAt DEFAULT SYSUTCDATETIME(),
                DeletedAt DATETIME2(3) NULL,
                Version ROWVERSION NOT NULL,
                CONSTRAINT FK_CF_FinanceHouseholdExpenseShares_User
                    FOREIGN KEY (OwnerUserId) REFERENCES dbo.BnkUsers (UserId),
                CONSTRAINT FK_CF_FinanceHouseholdExpenseShares_Household
                    FOREIGN KEY (HouseholdId) REFERENCES dbo.BnkHouseholds (HouseholdId),
                CONSTRAINT FK_CF_FinanceHouseholdExpenseShares_Transaction
                    FOREIGN KEY (TransactionId) REFERENCES dbo.CF_FinanceTransactions (TransactionId),
                CONSTRAINT CK_CF_FinanceHouseholdExpenseShares_Amount CHECK (Amount >= 0)
            );';

    IF OBJECT_ID(N'dbo.CF_FinanceHouseholdSettlements', N'U') IS NULL
        EXEC sys.sp_executesql N'
            CREATE TABLE dbo.CF_FinanceHouseholdSettlements (
                SettlementId INT IDENTITY(1,1) NOT NULL
                    CONSTRAINT PK_CF_FinanceHouseholdSettlements PRIMARY KEY,
                ClientId UNIQUEIDENTIFIER NOT NULL
                    CONSTRAINT UQ_CF_FinanceHouseholdSettlements_ClientId UNIQUE,
                OwnerUserId INT NOT NULL,
                HouseholdId INT NOT NULL,
                FromMemberId NVARCHAR(64) NOT NULL,
                ToMemberId NVARCHAR(64) NOT NULL,
                RegisteredByMemberId NVARCHAR(64) NULL,
                Amount DECIMAL(19,4) NOT NULL,
                SettlementDate DATETIME2(3) NOT NULL,
                Note NVARCHAR(1000) NULL,
                ExpenseTransactionId INT NULL,
                IncomeTransactionId INT NULL,
                CreatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceHouseholdSettlements_CreatedAt DEFAULT SYSUTCDATETIME(),
                UpdatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceHouseholdSettlements_UpdatedAt DEFAULT SYSUTCDATETIME(),
                DeletedAt DATETIME2(3) NULL,
                Version ROWVERSION NOT NULL,
                CONSTRAINT FK_CF_FinanceHouseholdSettlements_User
                    FOREIGN KEY (OwnerUserId) REFERENCES dbo.BnkUsers (UserId),
                CONSTRAINT FK_CF_FinanceHouseholdSettlements_Household
                    FOREIGN KEY (HouseholdId) REFERENCES dbo.BnkHouseholds (HouseholdId),
                CONSTRAINT FK_CF_FinanceHouseholdSettlements_Expense
                    FOREIGN KEY (ExpenseTransactionId) REFERENCES dbo.CF_FinanceTransactions (TransactionId),
                CONSTRAINT FK_CF_FinanceHouseholdSettlements_Income
                    FOREIGN KEY (IncomeTransactionId) REFERENCES dbo.CF_FinanceTransactions (TransactionId),
                CONSTRAINT CK_CF_FinanceHouseholdSettlements_Values CHECK (
                    Amount > 0 AND FromMemberId <> ToMemberId
                )
            );';

    IF OBJECT_ID(N'dbo.CF_FinanceCardPaymentSchedules', N'U') IS NULL
        EXEC sys.sp_executesql N'
            CREATE TABLE dbo.CF_FinanceCardPaymentSchedules (
                CardPaymentScheduleId INT IDENTITY(1,1) NOT NULL
                    CONSTRAINT PK_CF_FinanceCardPaymentSchedules PRIMARY KEY,
                ClientId UNIQUEIDENTIFIER NOT NULL
                    CONSTRAINT UQ_CF_FinanceCardPaymentSchedules_ClientId UNIQUE,
                OwnerUserId INT NOT NULL,
                HouseholdId INT NULL,
                AccountId INT NOT NULL,
                BillingMonth CHAR(7) NOT NULL,
                StatementDate DATE NOT NULL,
                PaymentDueDate DATE NULL,
                MinimumPaymentAmount DECIMAL(19,4) NULL,
                CreatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceCardPaymentSchedules_CreatedAt DEFAULT SYSUTCDATETIME(),
                UpdatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceCardPaymentSchedules_UpdatedAt DEFAULT SYSUTCDATETIME(),
                DeletedAt DATETIME2(3) NULL,
                Version ROWVERSION NOT NULL,
                CONSTRAINT FK_CF_FinanceCardPaymentSchedules_User
                    FOREIGN KEY (OwnerUserId) REFERENCES dbo.BnkUsers (UserId),
                CONSTRAINT FK_CF_FinanceCardPaymentSchedules_Household
                    FOREIGN KEY (HouseholdId) REFERENCES dbo.BnkHouseholds (HouseholdId),
                CONSTRAINT FK_CF_FinanceCardPaymentSchedules_Account
                    FOREIGN KEY (AccountId) REFERENCES dbo.CF_FinanceAccounts (AccountId),
                CONSTRAINT UQ_CF_FinanceCardPaymentSchedules_Account_Month
                    UNIQUE (AccountId, BillingMonth),
                CONSTRAINT CK_CF_FinanceCardPaymentSchedules_Amount CHECK (
                    MinimumPaymentAmount IS NULL OR MinimumPaymentAmount >= 0
                ),
                CONSTRAINT CK_CF_FinanceCardPaymentSchedules_BillingMonth CHECK (
                    LEN(BillingMonth) = 7
                    AND TRY_CONVERT(date, BillingMonth + ''-01'', 23) IS NOT NULL
                )
            );';

    IF OBJECT_ID(N'dbo.CF_FinanceTransactionMethods', N'U') IS NULL
        EXEC sys.sp_executesql N'
            CREATE TABLE dbo.CF_FinanceTransactionMethods (
                TransactionMethodId INT IDENTITY(1,1) NOT NULL
                    CONSTRAINT PK_CF_FinanceTransactionMethods PRIMARY KEY,
                ClientId UNIQUEIDENTIFIER NOT NULL
                    CONSTRAINT UQ_CF_FinanceTransactionMethods_ClientId UNIQUE,
                OwnerUserId INT NOT NULL,
                Name NVARCHAR(100) NOT NULL,
                AppliesTo VARCHAR(10) NOT NULL
                    CONSTRAINT DF_CF_FinanceTransactionMethods_AppliesTo DEFAULT ''BOTH'',
                IsDefault BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceTransactionMethods_IsDefault DEFAULT 0,
                IsPreferred BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceTransactionMethods_IsPreferred DEFAULT 0,
                CreatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceTransactionMethods_CreatedAt DEFAULT SYSUTCDATETIME(),
                UpdatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceTransactionMethods_UpdatedAt DEFAULT SYSUTCDATETIME(),
                DeletedAt DATETIME2(3) NULL,
                Version ROWVERSION NOT NULL,
                CONSTRAINT FK_CF_FinanceTransactionMethods_User
                    FOREIGN KEY (OwnerUserId) REFERENCES dbo.BnkUsers (UserId),
                CONSTRAINT CK_CF_FinanceTransactionMethods_AppliesTo CHECK (
                    AppliesTo IN (''BOTH'', ''INCOME'', ''EXPENSE'')
                )
            );';

    IF OBJECT_ID(N'dbo.CF_FinanceTransactions', N'U') IS NOT NULL
       AND NOT EXISTS (
            SELECT 1 FROM sys.foreign_keys
            WHERE name = N'FK_CF_FinanceTransactions_Subscription'
              AND parent_object_id = OBJECT_ID(N'dbo.CF_FinanceTransactions')
       )
        EXEC sys.sp_executesql N'
            ALTER TABLE dbo.CF_FinanceTransactions
            ADD CONSTRAINT FK_CF_FinanceTransactions_Subscription
                FOREIGN KEY (SubscriptionId)
                REFERENCES dbo.CF_FinanceSubscriptions (SubscriptionId);';

    IF OBJECT_ID(N'dbo.CF_FinanceTransactions', N'U') IS NOT NULL
       AND NOT EXISTS (
            SELECT 1 FROM sys.foreign_keys
            WHERE name = N'FK_CF_FinanceTransactions_ReimbursementDebt'
              AND parent_object_id = OBJECT_ID(N'dbo.CF_FinanceTransactions')
       )
        EXEC sys.sp_executesql N'
            ALTER TABLE dbo.CF_FinanceTransactions
            ADD CONSTRAINT FK_CF_FinanceTransactions_ReimbursementDebt
                FOREIGN KEY (ReimbursementDebtId)
                REFERENCES dbo.CF_FinancePersonalDebts (PersonalDebtId);';

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceHouseholdExpenseShares')
          AND name = N'UX_CF_FinanceHouseholdExpenseShares_Transaction_Member_Active'
    )
        EXEC sys.sp_executesql N'
            CREATE UNIQUE INDEX UX_CF_FinanceHouseholdExpenseShares_Transaction_Member_Active
                ON dbo.CF_FinanceHouseholdExpenseShares (TransactionId, MemberId)
                WHERE DeletedAt IS NULL;';

    DECLARE @Tables TABLE (TableName SYSNAME, IndexPrefix SYSNAME);
    INSERT INTO @Tables (TableName, IndexPrefix) VALUES
        (N'CF_FinanceAssets', N'CF_FinanceAssets'),
        (N'CF_FinanceSubscriptions', N'CF_FinanceSubscriptions'),
        (N'CF_FinanceSavingsGoals', N'CF_FinanceSavingsGoals'),
        (N'CF_FinancePersonalDebts', N'CF_FinancePersonalDebts'),
        (N'CF_FinanceHouseholdExpenseShares', N'CF_FinanceHouseholdExpenseShares'),
        (N'CF_FinanceHouseholdSettlements', N'CF_FinanceHouseholdSettlements'),
        (N'CF_FinanceCardPaymentSchedules', N'CF_FinanceCardPaymentSchedules'),
        (N'CF_FinanceTransactionMethods', N'CF_FinanceTransactionMethods');

    DECLARE @TableName SYSNAME;
    DECLARE @IndexPrefix SYSNAME;
    DECLARE table_cursor CURSOR LOCAL FAST_FORWARD FOR
        SELECT TableName, IndexPrefix FROM @Tables;
    OPEN table_cursor;
    FETCH NEXT FROM table_cursor INTO @TableName, @IndexPrefix;

    WHILE @@FETCH_STATUS = 0
    BEGIN
        DECLARE @OwnerIndex SYSNAME = N'IX_' + @IndexPrefix + N'_Owner_Version';
        DECLARE @HouseholdIndex SYSNAME = N'IX_' + @IndexPrefix + N'_Household_Version';

        IF NOT EXISTS (
            SELECT 1 FROM sys.indexes
            WHERE object_id = OBJECT_ID(N'dbo.' + @TableName) AND name = @OwnerIndex
        )
        BEGIN
            DECLARE @OwnerSql NVARCHAR(MAX) =
                N'CREATE INDEX ' + QUOTENAME(@OwnerIndex) + N' ON dbo.' +
                QUOTENAME(@TableName) + N' (OwnerUserId, Version) INCLUDE (DeletedAt);';
            EXEC sys.sp_executesql @OwnerSql;
        END;

        IF @TableName <> N'CF_FinancePersonalDebts'
           AND @TableName <> N'CF_FinanceTransactionMethods'
           AND NOT EXISTS (
                SELECT 1 FROM sys.indexes
                WHERE object_id = OBJECT_ID(N'dbo.' + @TableName) AND name = @HouseholdIndex
           )
        BEGIN
            DECLARE @HouseholdSql NVARCHAR(MAX) =
                N'CREATE INDEX ' + QUOTENAME(@HouseholdIndex) + N' ON dbo.' +
                QUOTENAME(@TableName) + N' (HouseholdId, Version) INCLUDE (DeletedAt)
                  WHERE HouseholdId IS NOT NULL;';
            EXEC sys.sp_executesql @HouseholdSql;
        END;

        FETCH NEXT FROM table_cursor INTO @TableName, @IndexPrefix;
    END;

    CLOSE table_cursor;
    DEALLOCATE table_cursor;

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF CURSOR_STATUS('local', 'table_cursor') >= 0
    BEGIN
        CLOSE table_cursor;
        DEALLOCATE table_cursor;
    END;
    IF @@TRANCOUNT > 0
        ROLLBACK TRANSACTION;
    THROW;
END CATCH;
