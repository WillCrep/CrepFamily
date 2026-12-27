SET XACT_ABORT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    IF OBJECT_ID(N'dbo.CF_FinanceAccounts', N'U') IS NULL
    BEGIN
        EXEC sys.sp_executesql N'
            CREATE TABLE dbo.CF_FinanceAccounts (
                AccountId INT IDENTITY(1,1) NOT NULL
                    CONSTRAINT PK_CF_FinanceAccounts PRIMARY KEY,
                ClientId UNIQUEIDENTIFIER NOT NULL,
                OwnerUserId INT NOT NULL,
                HouseholdId INT NULL,
                Name NVARCHAR(100) NOT NULL,
                Type NVARCHAR(50) NOT NULL,
                Balance DECIMAL(19,4) NOT NULL,
                Currency CHAR(3) NOT NULL,
                IsShared BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceAccounts_IsShared DEFAULT 0,
                OwnerMemberId NVARCHAR(64) NULL,
                AllowHouseholdPayments BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceAccounts_AllowHouseholdPayments DEFAULT 0,
                StatementDay TINYINT NULL,
                PaymentDueDay TINYINT NULL,
                InstallmentInterestRate DECIMAL(9,6) NOT NULL
                    CONSTRAINT DF_CF_FinanceAccounts_InstallmentInterestRate DEFAULT 0,
                InstallmentTea DECIMAL(9,6) NOT NULL
                    CONSTRAINT DF_CF_FinanceAccounts_InstallmentTea DEFAULT 0,
                MinimumPaymentPercentage DECIMAL(9,6) NOT NULL
                    CONSTRAINT DF_CF_FinanceAccounts_MinimumPaymentPercentage DEFAULT 0,
                AccountTypeId INT NULL,
                MultiCurrency BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceAccounts_MultiCurrency DEFAULT 0,
                AvailableForUse BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceAccounts_AvailableForUse DEFAULT 1,
                IsPreferredForTransactions BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceAccounts_IsPreferred DEFAULT 0,
                CreatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceAccounts_CreatedAt DEFAULT SYSUTCDATETIME(),
                UpdatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceAccounts_UpdatedAt DEFAULT SYSUTCDATETIME(),
                DeletedAt DATETIME2(3) NULL,
                Version ROWVERSION NOT NULL,
                CONSTRAINT UQ_CF_FinanceAccounts_ClientId UNIQUE (ClientId),
                CONSTRAINT FK_CF_FinanceAccounts_User
                    FOREIGN KEY (OwnerUserId) REFERENCES dbo.BnkUsers (UserId),
                CONSTRAINT FK_CF_FinanceAccounts_Household
                    FOREIGN KEY (HouseholdId) REFERENCES dbo.BnkHouseholds (HouseholdId),
                CONSTRAINT CK_CF_FinanceAccounts_SharedScope CHECK (
                    (IsShared = 0 AND HouseholdId IS NULL)
                    OR (IsShared = 1 AND HouseholdId IS NOT NULL)
                ),
                CONSTRAINT CK_CF_FinanceAccounts_StatementDay CHECK (
                    StatementDay IS NULL OR StatementDay BETWEEN 1 AND 31
                ),
                CONSTRAINT CK_CF_FinanceAccounts_PaymentDueDay CHECK (
                    PaymentDueDay IS NULL OR PaymentDueDay BETWEEN 1 AND 31
                )
            );';
    END;

    IF OBJECT_ID(N'dbo.CF_FinanceTransactions', N'U') IS NULL
    BEGIN
        EXEC sys.sp_executesql N'
            CREATE TABLE dbo.CF_FinanceTransactions (
                TransactionId INT IDENTITY(1,1) NOT NULL
                    CONSTRAINT PK_CF_FinanceTransactions PRIMARY KEY,
                ClientId UNIQUEIDENTIFIER NOT NULL,
                OwnerUserId INT NOT NULL,
                HouseholdId INT NULL,
                AccountId INT NOT NULL,
                CategoryId INT NULL,
                CategoryName NVARCHAR(200) NULL,
                AccountName NVARCHAR(100) NULL,
                Amount DECIMAL(19,4) NOT NULL,
                Type VARCHAR(20) NOT NULL,
                TransactionDate DATETIME2(3) NOT NULL,
                Description NVARCHAR(500) NULL,
                StoreName NVARCHAR(200) NULL,
                LocationAddress NVARCHAR(500) NULL,
                Latitude DECIMAL(9,6) NULL,
                Longitude DECIMAL(9,6) NULL,
                PaidBy NVARCHAR(100) NULL,
                MemberId NVARCHAR(64) NULL,
                Currency CHAR(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceTransactions_Currency DEFAULT ''PEN'',
                IsHousehold BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceTransactions_IsHousehold DEFAULT 0,
                IsHouseholdShared BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceTransactions_IsHouseholdShared DEFAULT 0,
                ItemsJson NVARCHAR(MAX) NULL,
                InstallmentPlanId NVARCHAR(64) NULL,
                InstallmentTotal INT NULL,
                InstallmentPaid INT NOT NULL
                    CONSTRAINT DF_CF_FinanceTransactions_InstallmentPaid DEFAULT 0,
                InstallmentAmount DECIMAL(19,4) NULL,
                InstallmentOriginalAmount DECIMAL(19,4) NULL,
                InstallmentCurrency CHAR(3) NULL,
                InstallmentStartDate DATE NULL,
                InstallmentTea DECIMAL(9,6) NULL,
                InstallmentPrincipalRemaining DECIMAL(19,4) NULL,
                TransactionMethod NVARCHAR(100) NULL,
                TransferId NVARCHAR(64) NULL,
                TransferAccountId INT NULL,
                AccountAmount DECIMAL(19,4) NULL,
                ExchangeRate DECIMAL(19,8) NULL,
                ExchangeRateSource NVARCHAR(50) NULL,
                ExchangeRateProvider NVARCHAR(100) NULL,
                ExchangeRateDate DATE NULL,
                SubscriptionId INT NULL,
                SubscriptionDueDate DATE NULL,
                ReimbursementDebtId INT NULL,
                CreatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceTransactions_CreatedAt DEFAULT SYSUTCDATETIME(),
                UpdatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceTransactions_UpdatedAt DEFAULT SYSUTCDATETIME(),
                DeletedAt DATETIME2(3) NULL,
                Version ROWVERSION NOT NULL,
                CONSTRAINT UQ_CF_FinanceTransactions_ClientId UNIQUE (ClientId),
                CONSTRAINT FK_CF_FinanceTransactions_User
                    FOREIGN KEY (OwnerUserId) REFERENCES dbo.BnkUsers (UserId),
                CONSTRAINT FK_CF_FinanceTransactions_Household
                    FOREIGN KEY (HouseholdId) REFERENCES dbo.BnkHouseholds (HouseholdId),
                CONSTRAINT FK_CF_FinanceTransactions_Account
                    FOREIGN KEY (AccountId) REFERENCES dbo.CF_FinanceAccounts (AccountId),
                CONSTRAINT FK_CF_FinanceTransactions_TransferAccount
                    FOREIGN KEY (TransferAccountId) REFERENCES dbo.CF_FinanceAccounts (AccountId),
                CONSTRAINT FK_CF_FinanceTransactions_Category
                    FOREIGN KEY (CategoryId) REFERENCES dbo.BnkCategories (CategoryId),
                CONSTRAINT CK_CF_FinanceTransactions_ItemsJson CHECK (
                    ItemsJson IS NULL OR ISJSON(ItemsJson) = 1
                ),
                CONSTRAINT CK_CF_FinanceTransactions_Installments CHECK (
                    (InstallmentTotal IS NULL OR InstallmentTotal > 0)
                    AND InstallmentPaid >= 0
                    AND (InstallmentTotal IS NULL OR InstallmentPaid <= InstallmentTotal)
                )
            );';
    END;

    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceAccounts')
          AND name = N'IX_CF_FinanceAccounts_Owner_Active'
    )
    BEGIN
        EXEC sys.sp_executesql N'
            CREATE INDEX IX_CF_FinanceAccounts_Owner_Active
                ON dbo.CF_FinanceAccounts (OwnerUserId, AccountId)
                WHERE DeletedAt IS NULL;';
    END;

    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceAccounts')
          AND name = N'IX_CF_FinanceAccounts_Household_Active'
    )
    BEGIN
        EXEC sys.sp_executesql N'
            CREATE INDEX IX_CF_FinanceAccounts_Household_Active
                ON dbo.CF_FinanceAccounts (HouseholdId, AccountId)
                WHERE DeletedAt IS NULL AND HouseholdId IS NOT NULL;';
    END;

    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceAccounts')
          AND name = N'IX_CF_FinanceAccounts_Owner_Version'
    )
    BEGIN
        EXEC sys.sp_executesql N'
                CREATE INDEX IX_CF_FinanceAccounts_Owner_Version
                    ON dbo.CF_FinanceAccounts (OwnerUserId, Version)
                    INCLUDE (DeletedAt);';
    END;

    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceAccounts')
          AND name = N'IX_CF_FinanceAccounts_Household_Version'
    )
    BEGIN
        EXEC sys.sp_executesql N'
                CREATE INDEX IX_CF_FinanceAccounts_Household_Version
                    ON dbo.CF_FinanceAccounts (HouseholdId, Version)
                    INCLUDE (DeletedAt)
                    WHERE HouseholdId IS NOT NULL;';
    END;

    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceTransactions')
          AND name = N'IX_CF_FinanceTransactions_Owner_Date'
    )
    BEGIN
        EXEC sys.sp_executesql N'
            CREATE INDEX IX_CF_FinanceTransactions_Owner_Date
                ON dbo.CF_FinanceTransactions
                    (OwnerUserId, TransactionDate DESC, TransactionId)
                INCLUDE (AccountId, CategoryId, Amount, Type, Currency)
                WHERE DeletedAt IS NULL;';
    END;

    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceTransactions')
          AND name = N'IX_CF_FinanceTransactions_Household_Date'
    )
    BEGIN
        EXEC sys.sp_executesql N'
            CREATE INDEX IX_CF_FinanceTransactions_Household_Date
                ON dbo.CF_FinanceTransactions
                    (HouseholdId, TransactionDate DESC, TransactionId)
                INCLUDE (AccountId, CategoryId, Amount, Type, Currency)
                WHERE DeletedAt IS NULL AND HouseholdId IS NOT NULL;';
    END;

    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceTransactions')
          AND name = N'IX_CF_FinanceTransactions_Owner_Version'
    )
    BEGIN
        EXEC sys.sp_executesql N'
            CREATE INDEX IX_CF_FinanceTransactions_Owner_Version
                ON dbo.CF_FinanceTransactions (OwnerUserId, Version)
                INCLUDE (DeletedAt);';
    END;

    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceTransactions')
          AND name = N'IX_CF_FinanceTransactions_Household_Version'
    )
    BEGIN
        EXEC sys.sp_executesql N'
            CREATE INDEX IX_CF_FinanceTransactions_Household_Version
                ON dbo.CF_FinanceTransactions (HouseholdId, Version)
                INCLUDE (DeletedAt)
                WHERE HouseholdId IS NOT NULL;';
    END;

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRANSACTION;
    THROW;
END CATCH;
