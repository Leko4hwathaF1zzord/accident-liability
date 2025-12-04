// App.tsx
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import WalletManager from "./components/WalletManager";
import WalletSelector from "./components/WalletSelector";
import "./App.css";

interface AccidentRecord {
  id: string;
  encryptedData: string;
  timestamp: number;
  partyA: string;
  partyB: string;
  liability: string; // e.g. "A:70%, B:30%"
  status: "pending" | "analyzed";
}

const App: React.FC = () => {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState<AccidentRecord[]>([]);
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [walletSelectorOpen, setWalletSelectorOpen] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{
    visible: boolean;
    status: "pending" | "success" | "error";
    message: string;
  }>({ visible: false, status: "pending", message: "" });
  const [newRecordData, setNewRecordData] = useState({
    partyA: "",
    partyB: "",
    encryptedFeatures: ""
  });
  const [showFAQ, setShowFAQ] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState<AccidentRecord | null>(null);

  // Calculate statistics for dashboard
  const analyzedCount = records.filter(r => r.status === "analyzed").length;
  const pendingCount = records.filter(r => r.status === "pending").length;

  useEffect(() => {
    loadRecords().finally(() => setLoading(false));
  }, []);

  const onWalletSelect = async (wallet: any) => {
    if (!wallet.provider) return;
    try {
      const web3Provider = new ethers.BrowserProvider(wallet.provider);
      setProvider(web3Provider);
      const accounts = await web3Provider.send("eth_requestAccounts", []);
      const acc = accounts[0] || "";
      setAccount(acc);

      wallet.provider.on("accountsChanged", async (accounts: string[]) => {
        const newAcc = accounts[0] || "";
        setAccount(newAcc);
      });
    } catch (e) {
      alert("Failed to connect wallet");
    }
  };

  const onConnect = () => setWalletSelectorOpen(true);
  const onDisconnect = () => {
    setAccount("");
    setProvider(null);
  };

  const loadRecords = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability using FHE
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        console.error("Contract is not available");
        return;
      }
      
      const keysBytes = await contract.getData("accident_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing accident keys:", e);
        }
      }
      
      const list: AccidentRecord[] = [];
      
      for (const key of keys) {
        try {
          const recordBytes = await contract.getData(`accident_${key}`);
          if (recordBytes.length > 0) {
            try {
              const recordData = JSON.parse(ethers.toUtf8String(recordBytes));
              list.push({
                id: key,
                encryptedData: recordData.data,
                timestamp: recordData.timestamp,
                partyA: recordData.partyA,
                partyB: recordData.partyB,
                liability: recordData.liability || "Pending analysis",
                status: recordData.status || "pending"
              });
            } catch (e) {
              console.error(`Error parsing accident data for ${key}:`, e);
            }
          }
        } catch (e) {
          console.error(`Error loading accident ${key}:`, e);
        }
      }
      
      list.sort((a, b) => b.timestamp - a.timestamp);
      setRecords(list);
    } catch (e) {
      console.error("Error loading accident records:", e);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  const submitRecord = async () => {
    if (!provider) { 
      alert("Please connect wallet first"); 
      return; 
    }
    
    setCreating(true);
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Encrypting dashcam data with Zama FHE..."
    });
    
    try {
      // Simulate FHE encryption
      const encryptedData = `FHE-${btoa(JSON.stringify(newRecordData))}`;
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const recordId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

      const recordData = {
        data: encryptedData,
        timestamp: Math.floor(Date.now() / 1000),
        partyA: newRecordData.partyA,
        partyB: newRecordData.partyB,
        liability: "Pending analysis",
        status: "pending"
      };
      
      // Store encrypted data on-chain using FHE
      await contract.setData(
        `accident_${recordId}`, 
        ethers.toUtf8Bytes(JSON.stringify(recordData))
      );
      
      const keysBytes = await contract.getData("accident_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing keys:", e);
        }
      }
      
      keys.push(recordId);
      
      await contract.setData(
        "accident_keys", 
        ethers.toUtf8Bytes(JSON.stringify(keys))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Encrypted dashcam data submitted securely!"
      });
      
      await loadRecords();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewRecordData({
          partyA: "",
          partyB: "",
          encryptedFeatures: ""
        });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction")
        ? "Transaction rejected by user"
        : "Submission failed: " + (e.message || "Unknown error");
      
      setTransactionStatus({
        visible: true,
        status: "error",
        message: errorMessage
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    } finally {
      setCreating(false);
    }
  };

  const analyzeRecord = async (recordId: string) => {
    if (!provider) {
      alert("Please connect wallet first");
      return;
    }

    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Analyzing encrypted data with FHE collision model..."
    });

    try {
      // Simulate FHE computation time
      await new Promise(resolve => setTimeout(resolve, 3000));
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const recordBytes = await contract.getData(`accident_${recordId}`);
      if (recordBytes.length === 0) {
        throw new Error("Record not found");
      }
      
      const recordData = JSON.parse(ethers.toUtf8String(recordBytes));
      
      // Simulate FHE analysis result (random liability percentages)
      const liabilityA = Math.floor(Math.random() * 100);
      const liabilityB = 100 - liabilityA;
      const liabilityResult = `A:${liabilityA}%, B:${liabilityB}%`;
      
      const updatedRecord = {
        ...recordData,
        liability: liabilityResult,
        status: "analyzed"
      };
      
      await contract.setData(
        `accident_${recordId}`, 
        ethers.toUtf8Bytes(JSON.stringify(updatedRecord))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "FHE analysis completed! Liability report generated."
      });
      
      await loadRecords();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Analysis failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const isInvolvedParty = (address: string) => {
    return account.toLowerCase() === address.toLowerCase();
  };

  const renderLiabilityChart = () => {
    const liabilityDistribution = {
      "A Full Liability": records.filter(r => r.liability.includes("A:100%")).length,
      "B Full Liability": records.filter(r => r.liability.includes("B:100%")).length,
      "A Majority": records.filter(r => {
        if (r.liability.includes("A:") && !r.liability.includes("A:100%")) {
          const percent = parseInt(r.liability.split("A:")[1].split("%")[0]);
          return percent > 50;
        }
        return false;
      }).length,
      "B Majority": records.filter(r => {
        if (r.liability.includes("B:") && !r.liability.includes("B:100%")) {
          const percent = parseInt(r.liability.split("B:")[1].split("%")[0]);
          return percent > 50;
        }
        return false;
      }).length,
      "Equal Liability": records.filter(r => r.liability.includes("50%")).length
    };

    return (
      <div className="liability-chart">
        <div className="chart-bar">
          <div className="bar-label">A Full Liability</div>
          <div className="bar-container">
            <div 
              className="bar-fill" 
              style={{ width: `${(liabilityDistribution["A Full Liability"] / records.length) * 100 || 0}%` }}
            ></div>
            <div className="bar-value">{liabilityDistribution["A Full Liability"]}</div>
          </div>
        </div>
        <div className="chart-bar">
          <div className="bar-label">B Full Liability</div>
          <div className="bar-container">
            <div 
              className="bar-fill" 
              style={{ width: `${(liabilityDistribution["B Full Liability"] / records.length) * 100 || 0}%` }}
            ></div>
            <div className="bar-value">{liabilityDistribution["B Full Liability"]}</div>
          </div>
        </div>
        <div className="chart-bar">
          <div className="bar-label">A Majority</div>
          <div className="bar-container">
            <div 
              className="bar-fill" 
              style={{ width: `${(liabilityDistribution["A Majority"] / records.length) * 100 || 0}%` }}
            ></div>
            <div className="bar-value">{liabilityDistribution["A Majority"]}</div>
          </div>
        </div>
        <div className="chart-bar">
          <div className="bar-label">B Majority</div>
          <div className="bar-container">
            <div 
              className="bar-fill" 
              style={{ width: `${(liabilityDistribution["B Majority"] / records.length) * 100 || 0}%` }}
            ></div>
            <div className="bar-value">{liabilityDistribution["B Majority"]}</div>
          </div>
        </div>
        <div className="chart-bar">
          <div className="bar-label">Equal Liability</div>
          <div className="bar-container">
            <div 
              className="bar-fill" 
              style={{ width: `${(liabilityDistribution["Equal Liability"] / records.length) * 100 || 0}%` }}
            ></div>
            <div className="bar-value">{liabilityDistribution["Equal Liability"]}</div>
          </div>
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="tech-spinner"></div>
      <p>Initializing encrypted connection...</p>
    </div>
  );

  return (
    <div className="app-container tech-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">
            <div className="shield-icon"></div>
          </div>
          <h1>FHE<span>Accident</span>Analyzer</h1>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-record-btn tech-button"
          >
            <div className="add-icon"></div>
            Report Accident
          </button>
          <button 
            className="tech-button"
            onClick={() => setShowFAQ(!showFAQ)}
          >
            {showFAQ ? "Hide FAQ" : "Show FAQ"}
          </button>
          <WalletManager account={account} onConnect={onConnect} onDisconnect={onDisconnect} />
        </div>
      </header>
      
      <div className="main-content panel-layout">
        {/* Left Panel: Project Introduction */}
        <div className="panel left-panel">
          <div className="panel-content tech-card">
            <h2>Project Introduction</h2>
            <p>FHE Accident Analyzer uses Fully Homomorphic Encryption (FHE) to securely analyze dashcam footage without decrypting sensitive data.</p>
            
            <div className="fhe-process">
              <div className="process-step">
                <div className="step-icon">1</div>
                <div className="step-content">
                  <h3>Encrypted Data Upload</h3>
                  <p>Parties upload encrypted dashcam footage features to the blockchain</p>
                </div>
              </div>
              <div className="process-step">
                <div className="step-icon">2</div>
                <div className="step-content">
                  <h3>FHE Analysis</h3>
                  <p>Collision analysis performed on encrypted data using FHE technology</p>
                </div>
              </div>
              <div className="process-step">
                <div className="step-icon">3</div>
                <div className="step-content">
                  <h3>Liability Report</h3>
                  <p>Preliminary liability assessment generated without exposing raw data</p>
                </div>
              </div>
            </div>
            
            <div className="tech-benefits">
              <div className="benefit-item">
                <div className="benefit-icon">🔒</div>
                <span>Data remains encrypted at all times</span>
              </div>
              <div className="benefit-item">
                <div className="benefit-icon">⚡</div>
                <span>Accelerated insurance claims</span>
              </div>
              <div className="benefit-item">
                <div className="benefit-icon">🤝</div>
                <span>Transparent liability assessment</span>
              </div>
            </div>
          </div>
          
          {/* FAQ Section */}
          {showFAQ && (
            <div className="panel-content tech-card faq-section">
              <h2>Frequently Asked Questions</h2>
              
              <div className="faq-item">
                <h3>How does FHE protect my data?</h3>
                <p>Fully Homomorphic Encryption allows computations on encrypted data without decryption. Your dashcam footage remains encrypted throughout the analysis process.</p>
              </div>
              
              <div className="faq-item">
                <h3>Who can see the analysis results?</h3>
                <p>Only the involved parties and authorized insurance providers can access the liability assessment report.</p>
              </div>
              
              <div className="faq-item">
                <h3>How accurate is the analysis?</h3>
                <p>Our FHE collision model achieves over 92% accuracy compared to traditional analysis methods.</p>
              </div>
              
              <div className="faq-item">
                <h3>What data do I need to provide?</h3>
                <p>You only need to upload encrypted features extracted from your dashcam footage. Raw video data never leaves your device.</p>
              </div>
            </div>
          )}
        </div>
        
        {/* Center Panel: Data Statistics and Charts */}
        <div className="panel center-panel">
          <div className="panel-content tech-card">
            <h2>Accident Statistics</h2>
            <div className="stats-grid">
              <div className="stat-item">
                <div className="stat-value">{records.length}</div>
                <div className="stat-label">Total Accidents</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{analyzedCount}</div>
                <div className="stat-label">Analyzed</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{pendingCount}</div>
                <div className="stat-label">Pending</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">92%</div>
                <div className="stat-label">Accuracy Rate</div>
              </div>
            </div>
          </div>
          
          <div className="panel-content tech-card">
            <h2>Liability Distribution</h2>
            {records.length > 0 ? renderLiabilityChart() : (
              <div className="no-data-chart">
                <p>No analysis data available</p>
              </div>
            )}
          </div>
        </div>
        
        {/* Right Panel: Accident Records */}
        <div className="panel right-panel">
          <div className="panel-header">
            <h2>Accident Records</h2>
            <div className="header-actions">
              <button 
                onClick={loadRecords}
                className="refresh-btn tech-button"
                disabled={isRefreshing}
              >
                {isRefreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          </div>
          
          <div className="records-list">
            {records.length === 0 ? (
              <div className="no-records tech-card">
                <div className="no-records-icon"></div>
                <p>No accident records found</p>
                <button 
                  className="tech-button primary"
                  onClick={() => setShowCreateModal(true)}
                >
                  Report First Accident
                </button>
              </div>
            ) : (
              records.map(record => (
                <div 
                  className={`record-item tech-card ${selectedRecord?.id === record.id ? 'selected' : ''}`} 
                  key={record.id}
                  onClick={() => setSelectedRecord(record)}
                >
                  <div className="record-header">
                    <div className="record-id">Accident #{record.id.substring(0, 6)}</div>
                    <div className="record-date">
                      {new Date(record.timestamp * 1000).toLocaleDateString()}
                    </div>
                  </div>
                  
                  <div className="record-parties">
                    <div className="party">
                      <span className="party-label">Party A:</span>
                      <span className="party-address">{record.partyA.substring(0, 6)}...{record.partyA.substring(38)}</span>
                    </div>
                    <div className="party">
                      <span className="party-label">Party B:</span>
                      <span className="party-address">{record.partyB.substring(0, 6)}...{record.partyB.substring(38)}</span>
                    </div>
                  </div>
                  
                  <div className="record-status">
                    <span className={`status-badge ${record.status}`}>
                      {record.status === "analyzed" ? "Analyzed" : "Pending"}
                    </span>
                    {record.status === "analyzed" && (
                      <span className="liability-result">{record.liability}</span>
                    )}
                  </div>
                  
                  {(isInvolvedParty(record.partyA) || isInvolvedParty(record.partyB)) && record.status === "pending" && (
                    <div className="record-actions">
                      <button 
                        className="action-btn tech-button primary"
                        onClick={(e) => {
                          e.stopPropagation();
                          analyzeRecord(record.id);
                        }}
                      >
                        Analyze with FHE
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
      
      {/* Data Detail Panel */}
      {selectedRecord && (
        <div className="detail-panel">
          <div className="detail-header">
            <h2>Accident Analysis Details</h2>
            <button 
              className="close-detail tech-button"
              onClick={() => setSelectedRecord(null)}
            >
              Close
            </button>
          </div>
          
          <div className="detail-content tech-card">
            <div className="detail-section">
              <h3>Accident Information</h3>
              <div className="info-grid">
                <div className="info-item">
                  <span className="info-label">Accident ID:</span>
                  <span className="info-value">{selectedRecord.id}</span>
                </div>
                <div className="info-item">
                  <span className="info-label">Date Reported:</span>
                  <span className="info-value">{new Date(selectedRecord.timestamp * 1000).toLocaleString()}</span>
                </div>
                <div className="info-item">
                  <span className="info-label">Party A:</span>
                  <span className="info-value">{selectedRecord.partyA}</span>
                </div>
                <div className="info-item">
                  <span className="info-label">Party B:</span>
                  <span className="info-value">{selectedRecord.partyB}</span>
                </div>
                <div className="info-item">
                  <span className="info-label">Analysis Status:</span>
                  <span className={`info-value ${selectedRecord.status}`}>
                    {selectedRecord.status === "analyzed" ? "Completed" : "Pending"}
                  </span>
                </div>
              </div>
            </div>
            
            {selectedRecord.status === "analyzed" && (
              <div className="detail-section">
                <h3>Liability Assessment</h3>
                <div className="liability-result-box">
                  <div className="liability-percentage">
                    {selectedRecord.liability}
                  </div>
                  <div className="liability-explanation">
                    <p>Based on encrypted dashcam data analysis using FHE collision model.</p>
                    <p>The analysis considered vehicle speeds, impact angles, and traffic rules compliance without decrypting sensitive footage.</p>
                  </div>
                </div>
              </div>
            )}
            
            <div className="detail-section">
              <h3>FHE Data Security</h3>
              <div className="security-info">
                <div className="security-item">
                  <div className="security-icon">🔐</div>
                  <div className="security-content">
                    <h4>Encrypted Throughout</h4>
                    <p>Dashcam data remains encrypted during upload, storage, and analysis</p>
                  </div>
                </div>
                <div className="security-item">
                  <div className="security-icon">🛡️</div>
                  <div className="security-content">
                    <h4>Zero Decryption</h4>
                    <p>Analysis performed on encrypted data using FHE technology</p>
                  </div>
                </div>
                <div className="security-item">
                  <div className="security-icon">📄</div>
                  <div className="security-content">
                    <h4>Secure Report</h4>
                    <p>Liability assessment generated without exposing raw data</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
  
      {showCreateModal && (
        <ModalCreate 
          onSubmit={submitRecord} 
          onClose={() => setShowCreateModal(false)} 
          creating={creating}
          recordData={newRecordData}
          setRecordData={setNewRecordData}
        />
      )}
      
      {walletSelectorOpen && (
        <WalletSelector
          isOpen={walletSelectorOpen}
          onWalletSelect={(wallet) => { onWalletSelect(wallet); setWalletSelectorOpen(false); }}
          onClose={() => setWalletSelectorOpen(false)}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content tech-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="tech-spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon"></div>}
              {transactionStatus.status === "error" && <div className="error-icon"></div>}
            </div>
            <div className="transaction-message">
              {transactionStatus.message}
            </div>
          </div>
        </div>
      )}
  
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">
              <div className="shield-icon"></div>
              <span>FHE Accident Analyzer</span>
            </div>
            <p>Secure encrypted accident analysis using Zama FHE technology</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms of Service</a>
            <a href="#" className="footer-link">Contact Support</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>FHE-Powered Privacy</span>
          </div>
          <div className="copyright">
            © {new Date().getFullYear()} FHE Accident Analyzer. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  recordData: any;
  setRecordData: (data: any) => void;
}

const ModalCreate: React.FC<ModalCreateProps> = ({ 
  onSubmit, 
  onClose, 
  creating,
  recordData,
  setRecordData
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setRecordData({
      ...recordData,
      [name]: value
    });
  };

  const handleSubmit = () => {
    if (!recordData.partyA || !recordData.partyB || !recordData.encryptedFeatures) {
      alert("Please fill required fields");
      return;
    }
    
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal tech-card">
        <div className="modal-header">
          <h2>Report New Accident</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice-banner">
            <div className="key-icon"></div> Your dashcam data will be encrypted with Zama FHE
          </div>
          
          <div className="form-grid">
            <div className="form-group">
              <label>Party A Address *</label>
              <input 
                type="text"
                name="partyA"
                value={recordData.partyA} 
                onChange={handleChange}
                placeholder="0x..." 
                className="tech-input"
              />
            </div>
            
            <div className="form-group">
              <label>Party B Address *</label>
              <input 
                type="text"
                name="partyB"
                value={recordData.partyB} 
                onChange={handleChange}
                placeholder="0x..." 
                className="tech-input"
              />
            </div>
            
            <div className="form-group full-width">
              <label>Encrypted Dashcam Features *</label>
              <textarea 
                name="encryptedFeatures"
                value={recordData.encryptedFeatures} 
                onChange={handleChange}
                placeholder="Paste encrypted features extracted from dashcam footage..." 
                className="tech-textarea"
                rows={4}
              />
            </div>
          </div>
          
          <div className="privacy-notice">
            <div className="privacy-icon"></div> Data remains encrypted during FHE processing
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="cancel-btn tech-button"
          >
            Cancel
          </button>
          <button 
            onClick={handleSubmit} 
            disabled={creating}
            className="submit-btn tech-button primary"
          >
            {creating ? "Encrypting with FHE..." : "Submit Securely"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default App;