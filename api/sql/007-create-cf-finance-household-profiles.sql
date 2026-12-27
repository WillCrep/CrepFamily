SET XACT_ABORT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    IF OBJECT_ID(N'dbo.CF_FinanceHouseholdMemberProfiles', N'U') IS NULL
        EXEC sys.sp_executesql N'
            CREATE TABLE dbo.CF_FinanceHouseholdMemberProfiles (
                ProfileId INT IDENTITY(1,1) NOT NULL
                    CONSTRAINT PK_CF_FinanceHouseholdMemberProfiles PRIMARY KEY,
                ClientId UNIQUEIDENTIFIER NOT NULL
                    CONSTRAINT UQ_CF_FinanceHouseholdMemberProfiles_ClientId UNIQUE,
                OwnerUserId INT NOT NULL,
                HouseholdId INT NOT NULL,
                BnkUserId INT NULL,
                Name NVARCHAR(100) NOT NULL,
                Role NVARCHAR(20) NOT NULL
                    CONSTRAINT DF_CF_FinanceHouseholdMemberProfiles_Role DEFAULT ''MEMBER'',
                IsOwner BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceHouseholdMemberProfiles_IsOwner DEFAULT 0,
                IsActive BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceHouseholdMemberProfiles_IsActive DEFAULT 1,
                CreatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceHouseholdMemberProfiles_CreatedAt DEFAULT SYSUTCDATETIME(),
                UpdatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceHouseholdMemberProfiles_UpdatedAt DEFAULT SYSUTCDATETIME(),
                DeletedAt DATETIME2(3) NULL,
                Version ROWVERSION NOT NULL,
                CONSTRAINT FK_CF_FinanceHouseholdMemberProfiles_Owner
                    FOREIGN KEY (OwnerUserId) REFERENCES dbo.BnkUsers (UserId),
                CONSTRAINT FK_CF_FinanceHouseholdMemberProfiles_Household
                    FOREIGN KEY (HouseholdId) REFERENCES dbo.BnkHouseholds (HouseholdId),
                CONSTRAINT FK_CF_FinanceHouseholdMemberProfiles_BnkUser
                    FOREIGN KEY (BnkUserId) REFERENCES dbo.BnkUsers (UserId),
                CONSTRAINT CK_CF_FinanceHouseholdMemberProfiles_Role CHECK (
                    Role IN (''OWNER'', ''ADMIN'', ''MEMBER'')
                )
            );';

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceHouseholdMemberProfiles')
          AND name = N'UX_CF_FinanceHouseholdMemberProfiles_Household_BnkUser_Active'
    )
        EXEC sys.sp_executesql N'
            CREATE UNIQUE INDEX UX_CF_FinanceHouseholdMemberProfiles_Household_BnkUser_Active
                ON dbo.CF_FinanceHouseholdMemberProfiles (HouseholdId, BnkUserId)
                WHERE BnkUserId IS NOT NULL AND DeletedAt IS NULL;';

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceHouseholdMemberProfiles')
          AND name = N'IX_CF_FinanceHouseholdMemberProfiles_Household_Version'
    )
        EXEC sys.sp_executesql N'
            CREATE INDEX IX_CF_FinanceHouseholdMemberProfiles_Household_Version
                ON dbo.CF_FinanceHouseholdMemberProfiles (HouseholdId, Version)
                INCLUDE (DeletedAt);';

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRANSACTION;
    THROW;
END CATCH;
